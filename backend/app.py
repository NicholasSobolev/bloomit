from collections import OrderedDict
from hashlib import sha256
from threading import Lock
from time import monotonic
import logging
import os
import re
from html.parser import HTMLParser
from urllib.parse import urlsplit
from flask import Flask, request, jsonify
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
import requests
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from dotenv import load_dotenv
from werkzeug.middleware.proxy_fix import ProxyFix
from whitenoise import WhiteNoise

from contributions import earlier_days, github_summary

load_dotenv()
app = Flask(__name__, static_folder=None)
# The Docker image puts the built frontend here. In development Vite serves it instead.
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
if os.path.isdir(STATIC_DIR):
    app.wsgi_app = WhiteNoise(app.wsgi_app, root=STATIC_DIR, index_file=True, max_age=0,
                              immutable_file_test=r"^/assets/")
# Trust forwarded client addresses only from the number of proxies the host really has.
PROXY_HOPS = int(os.getenv("TRUSTED_PROXY_HOPS", "0"))
if PROXY_HOPS:
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=PROXY_HOPS, x_proto=1)
GITHUB_API_URL = "https://api.github.com"
GITHUB_REDIRECT_URI = os.getenv("GITHUB_REDIRECT_URI", "http://localhost:5173/")
callback = urlsplit(GITHUB_REDIRECT_URI)
FRONTEND_ORIGIN = f"{callback.scheme}://{callback.netloc}"
CORS(app, origins=[FRONTEND_ORIGIN], supports_credentials=True, always_send=False)
TOKEN_COOKIE = "bloomit_github"
GITHUB_TIMEOUT = 10
logger = logging.getLogger(__name__)
limiter = Limiter(get_remote_address, app=app, default_limits=["120 per minute"], storage_uri="memory://")
# Signed-out visitors share one GitHub token, which allows about 30 searches a minute.
# These limits apply only to requests the cache could not answer.
PUBLIC_LIMITS = {
    "profiles": "10 per minute",
    "day": "10 per minute",
    "details": "6 per minute",
    "all": "6 per minute",
    "summary": "20 per minute; 300 per hour",
    "history": "20 per minute; 300 per hour",
}


def limit_public(kind):
    """Spend one signed-out request. Signed-in visitors use their own GitHub allowance."""
    if request.cookies.get(TOKEN_COOKIE):
        return
    with limiter.limit(PUBLIC_LIMITS[kind], scope=kind):
        pass


@app.errorhandler(429)
def too_many_requests(_error):
    return jsonify({"error": "Too many requests. Please wait a minute and try again."}), 429


@app.before_request
def check_origin():
    # CORS controls response access. Reject foreign writes before doing any work.
    if request.method == "POST" and request.origin != FRONTEND_ORIGIN:
        return jsonify({"error": "Invalid request origin"}), 403


def github_headers(*, public=False):
    headers = {"Accept": "application/vnd.github+json"}
    token = request.cookies.get(TOKEN_COOKIE)
    if public and not token:
        token = os.getenv("GITHUB_PUBLIC_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


@app.route("/search_profiles", methods=["GET"])
def search_profiles():
    query = (request.args.get("query") or "").strip()
    limit_raw = request.args.get("limit", "4")

    if not query:
        return jsonify({"profiles": []})

    try:
        limit = int(limit_raw)
    except ValueError:
        limit = 4

    limit = max(1, min(limit, 4))

    key = (query.lower(), limit)
    with cache_lock:
        cached = search_cache.get(key)
    if cached and monotonic() - cached[0] < SEARCH_TTL:
        return jsonify({"profiles": cached[1]})

    limit_public("profiles")
    headers = github_headers(public=True)

    try:
        response = requests.get(
            f"{GITHUB_API_URL}/search/users",
            timeout=GITHUB_TIMEOUT,
            headers=headers,
            params={"q": f"{query} in:login", "per_page": limit},
        )
        response.raise_for_status()
        items = response.json().get("items", [])
    except Exception as e:
        logger.error("Profile search failed (%s)", type(e).__name__)
        return jsonify({"profiles": []})

    profiles = [
        {
            "login": item.get("login"),
            "avatar_url": item.get("avatar_url"),
            "html_url": item.get("html_url"),
        }
        for item in items[:limit]
        if item.get("login")
    ]

    remember(search_cache, key, profiles)
    return jsonify({"profiles": profiles})


@app.get("/auth/config")
def auth_config():
    return jsonify({"redirect_uri": GITHUB_REDIRECT_URI})


@app.post("/auth")
def auth():
    body = request.get_json()
    code = body.get("code") if isinstance(body, dict) else None
    headers = {"Cache-Control": "no-store"}
    if not isinstance(code, str) or not code:
        return jsonify({"error": "Missing authorization code"}), 400, headers
    try:
        response = requests.post(
            "https://github.com/login/oauth/access_token",
            data={
                "client_id": os.getenv("GITHUB_CLIENT_ID"),
                "client_secret": os.getenv("GITHUB_CLIENT_SECRET"),
                "code": code,
                "redirect_uri": GITHUB_REDIRECT_URI,
            },
            headers={"Accept": "application/json"},
            timeout=GITHUB_TIMEOUT,
        )
        payload = response.json()
    except (requests.RequestException, ValueError) as exc:
        logger.error("GitHub token exchange failed (%s)", type(exc).__name__)
        return jsonify({"error": "GitHub token exchange failed"}), 502, headers

    if not response.ok or not isinstance(payload, dict) or payload.get("error") or not payload.get("access_token"):
        status = response.status_code if not response.ok else 400
        return jsonify({"error": "GitHub authorization failed"}), status, headers

    result = jsonify({"token_type": payload.get("token_type"), "scope": payload.get("scope")})
    result.headers.update(headers)
    result.set_cookie(
        TOKEN_COOKIE, payload["access_token"], httponly=True, samesite="Lax",
        secure=callback.scheme == "https" or request.is_secure,
    )
    return result


@app.get("/auth/user")
def current_user():
    headers = {"Cache-Control": "no-store"}
    if not request.cookies.get(TOKEN_COOKIE):
        return "", 204, headers
    try:
        response = requests.get(
            f"{GITHUB_API_URL}/user", headers=github_headers(), timeout=GITHUB_TIMEOUT
        )
        if response.status_code == 401:
            result = jsonify({"error": "GitHub session expired"})
            result.delete_cookie(TOKEN_COOKIE)
            return result, 401, headers
        response.raise_for_status()
        profile = response.json()
        scopes = {scope.strip() for scope in response.headers.get("X-OAuth-Scopes", "").split(",")}
        return jsonify(login=profile["login"], avatar_url=profile["avatar_url"],
                       can_read_contributions=bool(scopes & {"read:user", "user"})), 200, headers
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        logger.error("GitHub profile fetch failed (%s)", type(exc).__name__)
        return jsonify({"error": "GitHub profile fetch failed"}), 502, headers


@app.post("/logout")
def logout():
    token = request.cookies.get(TOKEN_COOKIE)
    result = app.response_class(status=204)
    result.delete_cookie(TOKEN_COOKIE)
    if not token:
        return result
    token_key = sha256(token.encode()).digest()
    with cache_lock:
        for key in list(activity_cache):
            if key[0] == token_key:
                del activity_cache[key]
    client_id = os.getenv("GITHUB_CLIENT_ID")
    client_secret = os.getenv("GITHUB_CLIENT_SECRET")
    if not client_id or not client_secret:
        return result, 503

    try:
        response = requests.delete(
            f"{GITHUB_API_URL}/applications/{client_id}/token",
            auth=(client_id, client_secret),
            json={"access_token": token},
            timeout=GITHUB_TIMEOUT,
        )
        response.raise_for_status()
    except requests.RequestException as exc:
        logger.error("GitHub token revocation failed (%s)", type(exc).__name__)
        return result, 502
    return result


class ContributionCalendar(HTMLParser):
    def __init__(self):
        super().__init__()
        self.days = {}

    def handle_starttag(self, tag, attrs):
        if tag != "td":
            return
        cell = dict(attrs)
        if cell.get("data-level") in ("0", "1", "2", "3", "4"):
            self.days[cell.get("data-date")] = cell["data-level"] != "0"


def contribution_days(username, today):
    # Public calendar dates are already day labels. Never forward the API token.
    url = f"https://github.com/users/{username}/contributions"
    calendar = ContributionCalendar()
    cursor = today
    active = set()
    params = {}
    while True:
        response = requests.get(url, params=params, timeout=GITHUB_TIMEOUT)
        response.raise_for_status()
        calendar.feed(response.text)
        calendar.close()
        start = cursor
        gap = False
        while cursor.isoformat() in calendar.days:
            if calendar.days[cursor.isoformat()]:
                active.add(cursor)
            elif cursor != today:
                gap = True
            cursor -= timedelta(days=1)

        if cursor == start or (today - cursor).days <= 30:
            raise ValueError("Incomplete GitHub calendar")
        # Only load older years when the current run reaches the calendar edge.
        if gap:
            return active
        params = {"from": f"{cursor.year}-01-01", "to": f"{cursor.year}-12-31"}
        calendar = ContributionCalendar()


def growth_percent(current, previous):
    growth = None
    if current is not None and previous is not None:
        growth = round((current - previous) / previous * 100, 1) if previous else (100 if current else 0)
    return growth


def activity_summary(username, today, token):
    if token:
        try:
            counts, stats, older = github_summary(username, today, token)
            current = sum(counts.get(today - timedelta(days=i), 0) for i in range(30))
            previous = sum(counts.get(today - timedelta(days=i), 0) for i in range(30, 60))
            return {
                "total_contributions": current,
                "previous_period_contributions": previous,
                "total_commits": stats["totalCommitContributions"],
                "restricted_contributions": stats["restrictedContributionsCount"],
                "growth_velocity_pct": growth_percent(current, previous),
                "has_history": older,
                "daily_contributions": {day.isoformat(): count for day, count in counts.items()
                                        if day >= today - timedelta(days=29)},
                "contribution_days": sorted(day.isoformat() for day in counts),
                **activity_stats(today, counts),
            }
        except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
            logger.warning("GitHub GraphQL unavailable (%s)", type(exc).__name__)

    try:
        days = contribution_days(username, today)
    except (requests.RequestException, ValueError) as exc:
        logger.error("Calendar fetch failed (%s)", type(exc).__name__)
        days = None
    return {
        "contribution_days": sorted(day.isoformat() for day in days) if days is not None else None,
        **activity_stats(today, days),
    }


@app.after_request
def private_activity(response):
    if request.endpoint == "get_commit_data":
        response.headers["Cache-Control"] = "private, no-store"
    return response


@app.route("/commit_activity", methods=["GET"])
def get_commit_data():
    username = request.args.get("username")
    try:
        viewer_zone = ZoneInfo(request.args.get("timezone", "UTC"))
    except (ZoneInfoNotFoundError, ValueError):
        return jsonify({"error": "Invalid time zone"}), 400

    now_utc = datetime.now(timezone.utc)
    today = now_utc.astimezone(viewer_zone).date()
    if not username:
        return jsonify({"error": "Missing username"}), 400

    if not re.fullmatch(r"[a-zA-Z0-9-]{1,39}", username):
        return jsonify({"error": "Invalid username"}), 400

    part = request.args.get("part", "all")
    token = request.cookies.get(TOKEN_COOKIE) or os.getenv("GITHUB_PUBLIC_TOKEN")
    day = None
    if part == "day":
        try:
            day = datetime.strptime(request.args.get("date", ""), "%Y-%m-%d").date()
        except ValueError:
            return jsonify({"error": "Invalid date"}), 400
        if not today - timedelta(days=29) <= day <= today:
            return jsonify({"error": "Date is outside the last 30 days"}), 400
    elif part not in {"details", "summary", "history"}:
        limit_public("all")
        return fetch_activity(username, viewer_zone, today, token, "all")

    # Never share signed-in responses across sessions or calendar boundaries.
    key = (sha256((token or "").encode()).digest(), username.lower(), viewer_zone.key, today, part, day)
    with cache_lock:
        cached = activity_cache.get(key)
    signed_in = bool(request.cookies.get(TOKEN_COOKIE))
    ttl = 3600 if part == "history" or (day and day < today) else 60 if signed_in else PUBLIC_TTL
    if request.args.get("refresh") == "1":
        # A signed-out refresh still cannot reload the same profile more than once a minute.
        ttl = 0 if signed_in else 60
    if cached and monotonic() - cached[0] < ttl:
        return jsonify(cached[1])
    limit_public(part)

    result = fetch_day(username, viewer_zone, day) if day else fetch_activity(username, viewer_zone, today, token, part)
    if isinstance(result, tuple):
        return result
    data = result.get_json()
    if part == "details" and data["search_failed"]:
        if cached and monotonic() - cached[0] < 900 and cached[1]["commit_days"]:
            return jsonify({**cached[1], "stale": True, "search_failed": True})
        return result
    remember(activity_cache, key, data)
    return result


PUBLIC_TTL = 600
SEARCH_TTL = 3600
activity_cache = OrderedDict()
search_cache = OrderedDict()
cache_lock = Lock()


def remember(cache, key, value):
    with cache_lock:
        cache[key] = (monotonic(), value)
        cache.move_to_end(key)
        if len(cache) > 512:
            cache.popitem(last=False)


def describe_commit(item):
    repository = item.get("repository", {})
    return {
        "message": item["commit"]["message"].split("\n")[0],
        "url": item["html_url"],
        "repository": repository.get("full_name") or repository.get("name") or "Unknown repository",
        "timestamp": item["commit"]["author"]["date"],
    }


def fetch_day(username, viewer_zone, day):
    # One search per day keeps very active profiles within GitHub's search limits.
    start = datetime.combine(day, time.min, tzinfo=viewer_zone)
    end = datetime.combine(day + timedelta(days=1), time.min, tzinfo=viewer_zone) - timedelta(seconds=1)
    try:
        response = requests.get(
            f"{GITHUB_API_URL}/search/commits",
            timeout=GITHUB_TIMEOUT,
            headers=github_headers(public=True),
            params={"q": f"author:{username} author-date:{start.isoformat()}..{end.isoformat()} merge:false",
                    "sort": "author-date", "order": "desc", "per_page": 100},
        )
        response.raise_for_status()
        data = response.json()
        # Forks and mirrors repeat the same commit.
        commits = {item["sha"]: describe_commit(item) for item in reversed(data["items"])
                   if len(item.get("parents", [])) <= 1}
        partial = bool(data.get("incomplete_results")) or data["total_count"] > len(data["items"])
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        logger.error("Day fetch failed (%s)", type(exc).__name__)
        return jsonify({"error": "Could not load commits"}), 502
    return jsonify({
        "date": day.isoformat(),
        "partial": partial,
        "commits": sorted(commits.values(), key=lambda commit: datetime.fromisoformat(
            commit["timestamp"].replace("Z", "+00:00")), reverse=True),
    })


def fetch_activity(username, viewer_zone, today, token, part):
    current_window_start = today - timedelta(days=29)
    previous_window_start = current_window_start - timedelta(days=30)
    if part == "history":
        if not token:
            return jsonify({"error": "History unavailable"}), 503
        try:
            return jsonify(earlier_days(username, today, token))
        except (requests.RequestException, ValueError, KeyError, TypeError):
            return jsonify({"error": "History unavailable"}), 502
    if part == "summary":
        summary = activity_summary(username, today, token)
        if summary["contribution_days"] is None:
            return jsonify({"error": "Could not load GitHub calendar"}), 502
        return jsonify({"today": today.isoformat(), **summary})

    headers = github_headers(public=True)
    seen = set()

    # date -> { count, message, url, commits }
    commit_day_map = {}
    total_commits = 0
    previous_period_commits = 0
    # Include a boundary day before filtering by the viewer's calendar.
    since = previous_window_start - timedelta(days=1)
    search_query_commit = f"author:{username} author-date:>={since} merge:false"

    search_failed = False
    try:
        page = 1
        complete = False
        while True:
            search_resp = requests.get(
                f"{GITHUB_API_URL}/search/commits",
                timeout=GITHUB_TIMEOUT,
                headers={**headers, "Accept": "application/vnd.github.cloak-preview"},
                params={"q": search_query_commit, "sort": "author-date", "order": "desc",
                        "per_page": 100, "page": page},
            )
            search_resp.raise_for_status()
            data = search_resp.json()

            for item in data["items"]:
                if len(item.get("parents", [])) > 1:
                    continue
                sha = item.get("sha")
                if sha:
                    if sha in seen:
                        continue
                    seen.add(sha)
                timestamp = item["commit"]["author"]["date"]
                authored_at = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
                local_day = authored_at.astimezone(viewer_zone).date()
                if not previous_window_start <= local_day <= today:
                    continue
                if local_day < current_window_start:
                    previous_period_commits += 1
                    continue

                total_commits += 1
                date = local_day.isoformat()
                commit_entry = describe_commit(item)

                if date not in commit_day_map:
                    commit_day_map[date] = {
                        "count": 0,
                        "message": commit_entry["message"],
                        "url": commit_entry["url"],
                        "commits": [],
                    }

                commit_day_map[date]["count"] += 1
                commit_day_map[date]["commits"].append(commit_entry)

            # Mirrored repositories can fill a page with copies of the same commit.
            # For capped searches collect at least one page of distinct recent commits.
            if data.get("incomplete_results") or (data["total_count"] > 1000 and total_commits >= 100):
                break
            if (page - 1) * 100 + len(data["items"]) == data["total_count"]:
                complete = True
                break
            if len(data["items"]) < 100 or page == 10 or (
                data["total_count"] > 1000 and previous_period_commits
            ):
                break
            page += 1
    except Exception as e:
        search_failed = True
        logger.error("Commit fetch failed (%s)", type(e).__name__)

    commit_days_list = [
        {
            "date": date,
            "count": info["count"],
            "message": info["message"],
            "url": info["url"],
            "commits": sorted(
                info["commits"],
                key=lambda commit: commit.get("timestamp", ""),
                reverse=True,
            ),
        }
        for date, info in sorted(commit_day_map.items())
    ]

    merged_prs = 0
    local_start = datetime.combine(current_window_start, time.min, tzinfo=viewer_zone)
    pr_since = local_start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    search_query = f"type:pr author:{username} merged:>={pr_since}"
    try:
        search_resp = requests.get(
            f"{GITHUB_API_URL}/search/issues",
            timeout=GITHUB_TIMEOUT,
            headers=headers,
            params={"q": search_query},
        )
        search_resp.raise_for_status()
        prs = search_resp.json()
        merged_prs = None if prs.get("incomplete_results") else prs["total_count"]
    except Exception as e:
        logger.error("PR fetch failed (%s)", type(e).__name__)
        merged_prs = None

    summary = {} if part == "details" else activity_summary(username, today, token)
    if (part != "details" and summary["contribution_days"] is None
            and not complete and not commit_days_list):
        return jsonify({"error": "Could not load GitHub activity"}), 502

    return jsonify({
        "today": today.isoformat(),
        "days_with_commits": list(commit_day_map),
        "merged_prs": merged_prs,
        "partial": not complete,
        "search_failed": search_failed or (not complete and not commit_days_list),
        "total_commits": total_commits if complete else None,
        "previous_period_commits": previous_period_commits if complete else None,
        "growth_velocity_pct": growth_percent(total_commits, previous_period_commits) if complete else None,
        "commit_days": commit_days_list,
        **summary,
    })


def activity_stats(today, active_days):
    if active_days is None:
        return {"active_days_this_month": None, "streak": None, "max_streak": None,
                "active_before_window": None}

    streak = max_streak = 0
    previous = None
    for day in sorted(active_days):
        streak = streak + 1 if previous and day - previous == timedelta(days=1) else 1
        max_streak = max(max_streak, streak)
        previous = day
    if previous and (today - previous).days > 1:
        streak = 0

    return {
        "active_days_this_month": sum(day >= today.replace(day=1) for day in active_days),
        "streak": streak,
        "max_streak": max_streak,
        "active_before_window": today - timedelta(days=30) in active_days,
    }


if __name__ == "__main__":
    app.run(debug=os.getenv("FLASK_DEBUG", "0") == "1")

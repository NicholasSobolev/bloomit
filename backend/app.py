import logging
import os
import re
from html.parser import HTMLParser
from urllib.parse import urlsplit
from flask import Flask, request, jsonify
from flask_cors import CORS
import requests
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from dotenv import load_dotenv

load_dotenv()
app = Flask(__name__)
GITHUB_API_URL = "https://api.github.com"
GITHUB_REDIRECT_URI = os.getenv("GITHUB_REDIRECT_URI", "http://localhost:5173/")
callback = urlsplit(GITHUB_REDIRECT_URI)
FRONTEND_ORIGIN = f"{callback.scheme}://{callback.netloc}"
CORS(app, origins=[FRONTEND_ORIGIN], supports_credentials=True, always_send=False)
TOKEN_COOKIE = "bloomit_github"
GITHUB_TIMEOUT = 10
logger = logging.getLogger(__name__)


@app.before_request
def check_origin():
    # CORS controls response access. Reject foreign writes before doing any work.
    if request.method == "POST" and request.origin != FRONTEND_ORIGIN:
        return jsonify({"error": "Invalid request origin"}), 403


def github_headers():
    headers = {"Accept": "application/vnd.github+json"}
    token = request.cookies.get(TOKEN_COOKIE)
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

    headers = github_headers()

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
        return jsonify(login=profile["login"], avatar_url=profile["avatar_url"]), 200, headers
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
    response = requests.get(
        f"https://github.com/users/{username}/contributions", timeout=GITHUB_TIMEOUT
    )
    response.raise_for_status()
    calendar = ContributionCalendar()
    calendar.feed(response.text)
    calendar.close()
    window = [today - timedelta(days=i) for i in range(31)]
    # A missing cell means unknown activity, not an inactive day.
    if any(day.isoformat() not in calendar.days for day in window):
        raise ValueError("Incomplete GitHub calendar")
    return {day for day in window if calendar.days[day.isoformat()]}


@app.route("/commit_activity", methods=["GET"])
def get_commit_data():
    username = request.args.get("username")
    try:
        viewer_zone = ZoneInfo(request.args.get("timezone", "UTC"))
    except (ZoneInfoNotFoundError, ValueError):
        return jsonify({"error": "Invalid time zone"}), 400

    now_utc = datetime.now(timezone.utc)
    today = now_utc.astimezone(viewer_zone).date()
    current_window_start = today - timedelta(days=29)
    previous_window_start = current_window_start - timedelta(days=30)

    if not username:
        return jsonify({"error": "Missing username"}), 400

    if not re.fullmatch(r"[a-zA-Z0-9-]{1,39}", username):
        return jsonify({"error": "Invalid username"}), 400

    headers = github_headers()

    # date -> { count, message, url, commits }
    commit_day_map = {}
    total_commits = 0
    previous_period_commits = 0
    # Include a boundary day before filtering by the viewer's calendar.
    since = previous_window_start - timedelta(days=1)
    search_query_commit = f"author:{username} author-date:>={since} merge:false"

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
                message = item["commit"]["message"].split("\n")[0]
                url = item["html_url"]
                repository_info = item.get("repository", {})
                repository = repository_info.get("full_name") or repository_info.get("name") or "Unknown repository"

                commit_entry = {
                    "message": message,
                    "url": url,
                    "repository": repository,
                    "timestamp": timestamp,
                }

                if date not in commit_day_map:
                    commit_day_map[date] = {
                        "count": 0,
                        "message": message,
                        "url": url,
                        "commits": [],
                    }

                commit_day_map[date]["count"] += 1
                commit_day_map[date]["commits"].append(commit_entry)

            # When GitHub's cap prevents exact totals, keep the newest page.
            if data.get("incomplete_results") or data["total_count"] > 1000:
                break
            if (page - 1) * 100 + len(data["items"]) == data["total_count"]:
                complete = True
                break
            if len(data["items"]) < 100 or page == 10:
                break
            page += 1
    except Exception as e:
        logger.error("Commit fetch failed (%s)", type(e).__name__)

    if not complete:
        growth_velocity_pct = None
    elif previous_period_commits == 0:
        growth_velocity_pct = 100.0 if total_commits > 0 else 0.0 #treat as 100% growth
    else:
        growth_velocity_pct = ((total_commits - previous_period_commits) / previous_period_commits) * 100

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

    try:
        active_days = contribution_days(username, today)
    except (requests.RequestException, ValueError) as exc:
        logger.error("Calendar fetch failed (%s)", type(exc).__name__)
        if not complete and not commit_days_list:
            return jsonify({"error": "Could not load GitHub activity"}), 502
        active_days = None

    return jsonify({
        "today": today.isoformat(),
        "contribution_days": sorted(day.isoformat() for day in active_days) if active_days is not None else None,
        **activity_stats(today, active_days),
        "days_with_commits": list(commit_day_map),
        "merged_prs": merged_prs,
        "total_commits": total_commits if complete else None,
        "previous_period_commits": previous_period_commits if complete else None,
        "growth_velocity_pct": round(growth_velocity_pct, 1) if complete else None,
        "commit_days": commit_days_list,
    })


def activity_stats(today, active_days):
    if active_days is None:
        return {"active_days_this_month": None, "streak": None, "max_streak": None,
                "active_before_window": None}

    streak = 0
    max_streak = 0
    for day in range(29, -1, -1):
        if today - timedelta(days=day) in active_days:
            streak += 1
            max_streak = max(max_streak, streak)
        elif day != 0:  # Today is still in progress.
            streak = 0

    # A full run through yesterday starts one day before the stats window.
    if streak == 29 and today not in active_days and today - timedelta(days=30) in active_days:
        streak = 30
        max_streak = 30

    return {
        "active_days_this_month": sum(day >= today.replace(day=1) for day in active_days),
        "streak": streak,
        "max_streak": max_streak,
        "active_before_window": today - timedelta(days=30) in active_days,
    }


if __name__ == "__main__":
    app.run(debug=os.getenv("FLASK_DEBUG", "0") == "1")

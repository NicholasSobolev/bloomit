import os
from flask import Flask, request, jsonify
from flask_cors import CORS
import requests
from datetime import datetime, timedelta
from datetime import timezone
from dotenv import load_dotenv

load_dotenv()
app = Flask(__name__)
CORS(app)
GITHUB_API_URL = "https://api.github.com"

def github_headers():
    headers = {"Accept": "application/vnd.github+json"}
    auth = request.authorization
    if auth and auth.type == "bearer" and auth.token:
        headers["Authorization"] = f"Bearer {auth.token}"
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
            headers=headers,
            params={"q": f"{query} in:login", "per_page": limit},
        )
        response.raise_for_status()
        items = response.json().get("items", [])
    except Exception as e:
        print("Profile search error:", e)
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

@app.post("/auth")
def auth():
    body = request.get_json()
    code = body.get("code") if isinstance(body, dict) else None
    if not isinstance(code, str) or not code:
        return jsonify({"error": "Missing authorization code"}), 400
    token_response = requests.post(
        "https://github.com/login/oauth/access_token",
        data={
            "client_id": os.getenv("GITHUB_CLIENT_ID"),
            "client_secret": os.getenv("GITHUB_CLIENT_SECRET"),
            "code": code,
            "redirect_uri": "http://localhost:5173/",
        },
        headers={"Accept": "application/json"},
    )
    return jsonify(token_response.json()), token_response.status_code, {"Cache-Control": "no-store"}

@app.route("/commit_activity", methods=["GET"])
def get_commit_data():
    username = request.args.get("username")
    now_utc = datetime.now(timezone.utc)
    current_window_start = now_utc - timedelta(days=30)
    previous_window_start = now_utc - timedelta(days=60)
    since = previous_window_start.isoformat()

    if not username:
        return jsonify({"error": "Missing username"}), 400

    headers = github_headers()

    # date -> { count, message, url, commits }
    commit_day_map = {}
    total_commits = 0
    previous_period_commits = 0
    search_query_commit = f"author:{username} author-date:>={since[:10]}"

    try:
        page = 1
        while True:
            search_resp = requests.get(
                f"{GITHUB_API_URL}/search/commits",
                headers={**headers, "Accept": "application/vnd.github.cloak-preview"},
                params={"q": search_query_commit, "per_page": 100, "page": page},
            )
            search_resp.raise_for_status()
            data = search_resp.json()

            for item in data.get("items", []):
                date = item["commit"]["author"]["date"][:10]
                timestamp = item["commit"]["author"]["date"]
                authored_at = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
                message = item["commit"]["message"].split("\n")[0]
                url = item["html_url"]
                repository_info = item.get("repository", {})
                repository = repository_info.get("full_name") or repository_info.get("name") or "Unknown repository"

                if authored_at >= current_window_start:
                    total_commits += 1
                else:
                    previous_period_commits += 1

                if authored_at < current_window_start:
                    continue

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

            if len(data["items"]) < 100:
                break
            page += 1
            if page > 10:
                break
    except Exception as e:
        print("Commit fetch error:", e)

    if previous_period_commits == 0:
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
    search_query = f"type:pr author:{username} merged:>={since[:10]}"
    try:
        search_resp = requests.get(
            f"{GITHUB_API_URL}/search/issues",
            headers=headers,
            params={"q": search_query},
        )
        search_resp.raise_for_status()
        merged_prs = search_resp.json().get("total_count", 0)
    except Exception as e:
        print("PR fetch error:", e)
        merged_prs = None

    today = datetime.now().date()
    streak = 0
    max_streak = 0
    commit_days_set = set(commit_day_map.keys())
    for day in range(30, -1, -1):
        check_date = (today - timedelta(days=day)).isoformat()
        if check_date in commit_days_set:
            streak += 1
            max_streak = max(max_streak, streak)
        else:
            streak = 0

    return jsonify({
        "streak": streak,
        "max_streak": max_streak,
        "days_with_commits": list(commit_days_set),
        "merged_prs": merged_prs,
        "total_commits": total_commits,
        "previous_period_commits": previous_period_commits,
        "growth_velocity_pct": round(growth_velocity_pct, 1),
        "commit_days": commit_days_list,
    })

if __name__ == "__main__":
    app.run(debug=True)

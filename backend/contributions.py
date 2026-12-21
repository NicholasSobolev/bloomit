"""Public GitHub contribution dates and commit totals independent of search pagination."""

from datetime import date, timedelta

import requests


CALENDAR = "contributionCalendar { weeks { contributionDays { date contributionCount } } }"
SUMMARY = """
query($login: String!, $since: DateTime!, $start: DateTime!, $end: DateTime!) {
  user(login: $login) {
    history: contributionsCollection(from: $since, to: $end) {
      contributionYears
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }
    current: contributionsCollection(from: $start, to: $end) { totalCommitContributions restrictedContributionsCount }
  }
}
"""


def query_user(token, query, variables):
    response = requests.post(
        "https://api.github.com/graphql",
        headers={"Authorization": f"Bearer {token}"},
        json={"query": query, "variables": variables},
        timeout=10,
    )
    response.raise_for_status()
    payload = response.json()
    if payload.get("errors") or not payload.get("data", {}).get("user"):
        raise ValueError("GitHub could not return contribution data")
    return payload["data"]["user"]


def calendar_counts(collection, start, end):
    counts = {}
    for week in collection["contributionCalendar"]["weeks"]:
        for cell in week["contributionDays"]:
            day = date.fromisoformat(cell["date"])
            if start <= day <= end:
                counts[day] = cell["contributionCount"]
    if len(counts) != (end - start).days + 1:
        raise ValueError("Incomplete GitHub calendar")
    return {day: count for day, count in counts.items() if count}


def github_summary(username, today, token):
    # Calendar dates are GitHub day labels. Use adjacent inclusive date ranges.
    start = today - timedelta(days=29)
    since = today - timedelta(days=364)
    user = query_user(token, SUMMARY, {
        "since": f"{since}T00:00:00Z",
        "login": username,
        "start": f"{start}T00:00:00Z",
        "end": f"{today}T23:59:59Z",
    })
    counts = calendar_counts(user["history"], since, today)
    older = any(year <= since.year for year in user["history"]["contributionYears"])
    return counts, user["current"], older


def earlier_days(username, today, token):
    end = today - timedelta(days=365)
    user = query_user(token, """
        query($login: String!) {
          user(login: $login) { contributionsCollection { contributionYears } }
        }
    """, {"login": username})
    years = [year for year in user["contributionsCollection"]["contributionYears"] if year <= end.year]
    days = set()
    # Batch years so even long-lived accounts need only a few requests.
    for offset in range(0, len(years), 5):
        fields = " ".join(
            f'y{year}: contributionsCollection(from: "{year}-01-01T00:00:00Z", '
            f'to: "{year}-12-31T23:59:59Z") {{ {CALENDAR} }}'
            for year in years[offset:offset + 5]
        )
        calendars = query_user(token, f"query($login: String!) {{ user(login: $login) {{ {fields} }} }}",
                               {"login": username})
        for year in years[offset:offset + 5]:
            start = date(year, 1, 1)
            last = min(end, date(year, 12, 31))
            days.update(calendar_counts(calendars[f"y{year}"], start, last))
    return sorted(day.isoformat() for day in days)

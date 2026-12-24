from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from unittest import TestCase
from unittest.mock import Mock, patch

import requests

from app import app, contribution_days, activity_cache, limiter


class ActivityTests(TestCase):
    def setUp(self):
        activity_cache.clear()
        limiter.reset()
        env = patch.dict("os.environ", {"GITHUB_PUBLIC_TOKEN": ""})
        env.start()
        self.addCleanup(env.stop)

    # March 31 in UTC, still March 30 in Toronto.
    now = datetime(2026, 3, 31, 2, tzinfo=timezone.utc)

    def calendar(self, offsets, zone="UTC"):
        today = self.now.astimezone(ZoneInfo(zone)).date()
        return "".join(
            f'<td data-level="{4 if i in offsets else 0}" data-date="{today - timedelta(days=i)}"></td>'
            for i in range(366)
        )

    def activity(self, offsets, zone="America/Toronto"):
        items = [
            {
                "commit": {
                    "author": {"date": (self.now - timedelta(days=offset)).isoformat()},
                    "message": "Practice",
                },
                "html_url": "https://example.com/commit",
            }
            for offset in offsets
        ]
        with patch("app.datetime", wraps=datetime) as clock, patch("app.requests.get") as get:
            clock.now.return_value = self.now
            get.return_value.json.side_effect = [{"items": items, "total_count": len(items)}, {"total_count": 0}]
            get.return_value.text = self.calendar(offsets, zone)
            response = app.test_client().get(
                "/commit_activity", query_string={"username": "learner", "timezone": zone}
            )
        self.assertEqual(response.status_code, 200)
        return response.get_json()

    def test_streaks(self):
        for offsets, streak, best in [
            ([], 0, 0),
            ([0], 1, 1),
            (range(1, 13), 12, 12),
            (range(2, 14), 0, 12),
            (range(30), 30, 30),
        ]:
            with self.subTest(offsets=offsets):
                data = self.activity(offsets)
                self.assertEqual(data["today"], "2026-03-30")
                self.assertEqual(data["streak"], streak)
                self.assertEqual(data["max_streak"], best)
                self.assertEqual(data["active_days_this_month"], len(offsets))
                self.assertEqual(len(data["commit_days"]), len(offsets))

    def test_streak_extends_beyond_commit_window(self):
        data = self.activity(range(91))
        self.assertEqual(data["streak"], 91)
        self.assertEqual(data["max_streak"], 91)
        self.assertEqual(len(data["commit_days"]), 30)

    def test_unbroken_calendar_loads_the_previous_year(self):
        today = self.now.date()
        older = "".join(
            f'<td data-level="{int(i < 400)}" data-date="{today - timedelta(days=i)}"></td>'
            for i in range(366, 401)
        )
        with patch("app.requests.get", side_effect=[
            Mock(text=self.calendar(range(366))), Mock(text=older)
        ]) as get:
            self.assertEqual(len(contribution_days("learner", today)), 400)
            self.assertEqual(get.call_args.kwargs["params"]["from"], "2025-01-01")

    def test_full_streak_through_yesterday(self):
        data = self.activity(range(1, 31))
        self.assertEqual(data["streak"], 30)
        self.assertEqual(len(data["commit_days"]), 29)

    def test_local_day_and_calendar_month(self):
        data = self.activity([0, 0, 30], "Asia/Tokyo")
        self.assertEqual(data["today"], "2026-03-31")
        self.assertEqual(data["days_with_commits"], ["2026-03-31"])
        self.assertEqual(data["active_days_this_month"], 2)
        self.assertEqual(data["previous_period_commits"], 1)
        self.assertTrue(data["active_before_window"])

    def test_merge_commits_do_not_count_toward_activity(self):
        def commit(offset, parents, message="Update docs"):
            return {
                "parents": [{"sha": sha} for sha in parents],
                "commit": {
                    "author": {"date": (self.now - timedelta(days=offset)).isoformat()},
                    "message": message,
                },
                "html_url": "https://example.com/commit",
            }

        items = [
            commit(0, ["a", "b"]),
            commit(0, ["a"], "Merge pull request #42"),
            commit(1, ["a", "b", "c"]),
            commit(30, ["a", "b"]),
            commit(31, []),
        ]
        with patch("app.datetime", wraps=datetime) as clock, patch("app.requests.get") as get:
            clock.now.return_value = self.now
            get.return_value.json.side_effect = [{"items": items, "total_count": len(items)}, {"total_count": 2}]
            get.return_value.text = self.calendar([0])
            response = app.test_client().get("/commit_activity?username=learner")

        self.assertIn("merge:false", get.call_args_list[0].kwargs["params"]["q"].split())
        data = response.get_json()
        self.assertEqual(data["merged_prs"], 2)
        self.assertEqual(data["total_commits"], 1)
        self.assertEqual(data["previous_period_commits"], 1)
        self.assertEqual(data["growth_velocity_pct"], 0)
        self.assertFalse(data["active_before_window"])
        self.assertEqual(data["active_days_this_month"], 1)
        self.assertEqual(data["streak"], 1)
        self.assertEqual(data["days_with_commits"], ["2026-03-31"])
        day, = data["commit_days"]
        self.assertEqual(day["count"], 1)
        self.assertEqual([c["message"] for c in day["commits"]], ["Merge pull request #42"])

    def test_calendar_survives_capped_incomplete_or_failed_search(self):
        item = {"commit": {"author": {"date": self.now.isoformat()}, "message": "Practice"},
                "html_url": "https://example.com/commit"}
        for search, count in [
            (Mock(json=lambda: {"items": [item] * 100, "total_count": 154892}), 100),
            (Mock(json=lambda: {"items": [item], "total_count": 1, "incomplete_results": True}), 1),
            (requests.Timeout(), 0),
        ]:
            responses = [search, Mock(json=lambda: {"total_count": 2}), Mock(text=self.calendar(range(1, 31)))]
            with self.subTest(count=count), patch("app.datetime", wraps=datetime) as clock, patch("app.requests.get", side_effect=responses) as get:
                clock.now.return_value = self.now
                client = app.test_client()

                data = client.get("/commit_activity?username=learner").get_json()
                self.assertEqual(get.call_args_list[0].kwargs["params"]["sort"], "author-date")
                self.assertNotIn("headers", get.call_args.kwargs)
                self.assertEqual(data["streak"], 30)
                self.assertEqual(data["max_streak"], 30)
                self.assertEqual(len(data["contribution_days"]), 30)
                self.assertNotIn(data["today"], data["contribution_days"])
                self.assertIsNone(data["total_commits"])
                self.assertIsNone(data["growth_velocity_pct"])
                self.assertEqual(sum(d["count"] for d in data["commit_days"]), count)

    def test_graphql_summary_is_independent_of_commit_search(self):
        today = self.now.date()
        cells = [{"date": (today - timedelta(days=i)).isoformat(), "contributionCount": int(i < 91)}
                 for i in range(365)]
        user = {
            "history": {"contributionYears": [2026, 2025],
                        "contributionCalendar": {"weeks": [{"contributionDays": cells}]}},
            "current": {"totalCommitContributions": 26, "restrictedContributionsCount": 19},
        }
        with patch.dict("os.environ", {"GITHUB_PUBLIC_TOKEN": "fixture"}), patch(
            "app.datetime", wraps=datetime
        ) as clock, patch("app.requests.post") as post, patch("app.requests.get") as get:
            clock.now.return_value = self.now
            post.return_value.json.return_value = {"data": {"user": user}}
            data = app.test_client().get("/commit_activity?username=learner&part=summary").get_json()
        get.assert_not_called()
        self.assertEqual(post.call_args.kwargs["headers"]["Authorization"], "Bearer fixture")
        self.assertEqual(data["streak"], 91)
        self.assertEqual(data["total_commits"], 26)
        self.assertEqual(data["restricted_contributions"], 19)
        self.assertEqual(data["total_contributions"], 30)
        self.assertEqual(data["growth_velocity_pct"], 0)
        self.assertTrue(data["has_history"])
        self.assertEqual(len(data["daily_contributions"]), 30)

    def test_session_calendar_and_cache_do_not_leak_into_public_profile(self):
        url = "/commit_activity?username=learner&part=summary"
        client = app.test_client()
        today = self.now.date()
        with patch.dict("os.environ", {"GITHUB_PUBLIC_TOKEN": "public"}), patch(
            "app.datetime", wraps=datetime
        ) as clock, patch("app.github_summary") as summary:
            clock.now.return_value = self.now
            summary.side_effect = [
                ({today: 26, today - timedelta(days=29): 28, today - timedelta(days=30): 27},
                 {"totalCommitContributions": 26, "restrictedContributionsCount": 19}, True),
                ({today: 26, today - timedelta(days=29): 28},
                 {"totalCommitContributions": 38, "restrictedContributionsCount": 0}, True),
            ]
            public = client.get(url).get_json()
            self.assertEqual(public["total_commits"], 26)
            self.assertEqual(public["total_contributions"], 54)
            self.assertEqual(public["growth_velocity_pct"], 100)
            client.set_cookie("bloomit_github", "session")
            private = client.get(url)
            self.assertEqual(private.get_json()["total_commits"], 38)
            self.assertEqual(private.headers["Cache-Control"], "private, no-store")
            self.assertEqual(client.get(url).get_json(), private.get_json())
            client.delete_cookie("bloomit_github")
            self.assertEqual(client.get(url).get_json(), public)
            self.assertEqual([call.args[2] for call in summary.call_args_list], ["public", "session"])

    def test_failed_refresh_keeps_cached_commits_and_retry_can_recover(self):
        client = app.test_client()
        client.set_cookie("bloomit_github", "session")
        url = "/commit_activity?username=learner&part=details"
        item = {"sha": "abc", "html_url": "https://example.com/abc",
                "commit": {"author": {"date": self.now.isoformat()}, "message": "First"}}
        success = Mock(json=lambda: {"items": [item], "total_count": 1})
        prs = Mock(json=lambda: {"total_count": 0})
        with patch("app.datetime", wraps=datetime) as clock, patch(
            "app.requests.get", side_effect=[success, prs, requests.Timeout(), prs, success, prs]
        ) as get:
            clock.now.return_value = self.now
            original = client.get(url).get_json()
            self.assertEqual(client.get(url).get_json(), original)
            self.assertEqual(get.call_count, 2)
            with self.assertLogs("app"):
                failed = client.get(url + "&refresh=1").get_json()
            self.assertTrue(failed["search_failed"])
            self.assertTrue(failed["stale"])
            self.assertEqual(failed["commit_days"], original["commit_days"])
            self.assertFalse(client.get(url + "&refresh=1").get_json()["search_failed"])

    def test_graphql_failure_falls_back_without_forwarding_credentials(self):
        with patch.dict("os.environ", {"GITHUB_PUBLIC_TOKEN": "fixture"}), patch(
            "app.datetime", wraps=datetime
        ) as clock, patch("app.requests.post") as post, patch("app.requests.get") as get, self.assertLogs("app"):
            clock.now.return_value = self.now
            post.return_value.json.return_value = {"errors": [{"message": "Rate limited"}]}
            get.return_value.text = self.calendar(range(40))
            data = app.test_client().get("/commit_activity?username=learner&part=summary").get_json()
        self.assertNotIn("headers", get.call_args.kwargs)
        self.assertEqual(data["streak"], 40)
        self.assertNotIn("total_commits", data)

    def test_capped_search_continues_past_a_page_of_mirrors(self):
        item = {"sha": "first", "html_url": "https://example.com/first",
                "commit": {"author": {"date": self.now.isoformat()}, "message": "Practice"}}
        second = dict(item, sha="second", html_url="https://example.com/second")
        with patch("app.datetime", wraps=datetime) as clock, patch("app.requests.get") as get:
            clock.now.return_value = self.now
            get.return_value.json.side_effect = [
                {"items": [item] * 100, "total_count": 5000},
                {"items": [item, second], "total_count": 5000},
                {"total_count": 0},
            ]
            data = app.test_client().get("/commit_activity?username=learner&part=details").get_json()
        self.assertTrue(data["partial"])
        self.assertEqual(data["commit_days"][0]["count"], 2)
        self.assertEqual(get.call_args_list[1].kwargs["params"]["page"], 2)

    def test_details_deduplicate_mirrored_commits_without_fetching_calendar(self):
        item = {"sha": "abc", "commit": {"author": {"date": self.now.isoformat()}, "message": "Work"}}
        items = [dict(item, html_url=f"https://example.com/{repo}/abc") for repo in ("one", "two")]
        with patch("app.datetime", wraps=datetime) as clock, patch("app.requests.get") as get:
            clock.now.return_value = self.now
            get.return_value.json.side_effect = [{"items": items, "total_count": 2}, {"total_count": 0}]
            data = app.test_client().get("/commit_activity?username=learner&part=details").get_json()
        self.assertEqual(get.call_count, 2)
        self.assertEqual(data["commit_days"][0]["count"], 1)
        self.assertFalse(data["partial"])

    def day(self, date, **query):
        with patch("app.datetime", wraps=datetime) as clock:
            clock.now.return_value = self.now
            return app.test_client().get("/commit_activity", query_string={
                "username": "learner", "timezone": "America/Toronto", "part": "day", "date": date, **query})

    def test_day_searches_one_local_day_without_mirrors_or_merges(self):
        def commit(sha, hour, parents=1):
            return {"sha": sha, "parents": [{}] * parents, "html_url": f"https://example.com/{sha}",
                    "repository": {"full_name": "learner/app"},
                    "commit": {"author": {"date": f"2026-03-12T{hour:02}:00:00-04:00"}, "message": f"{sha}\n\nbody"}}

        items = [commit("b", 12), commit("a", 9), commit("b", 12), commit("merge", 13, 2)]
        with patch("app.requests.get") as get:
            get.return_value.json.return_value = {"items": items, "total_count": 250}
            response = self.day("2026-03-12")
            self.day("2026-03-12")
        self.assertEqual(get.call_count, 1)
        self.assertIn("author-date:2026-03-12T00:00:00-04:00..2026-03-12T23:59:59-04:00",
                      get.call_args.kwargs["params"]["q"])
        data = response.get_json()
        self.assertEqual([item["message"] for item in data["commits"]], ["b", "a"])
        self.assertTrue(data["partial"])

    def test_day_failure_is_not_cached(self):
        with patch("app.requests.get", side_effect=requests.Timeout):
            self.assertEqual(self.day("2026-03-12").status_code, 502)
        with patch("app.requests.get") as get:
            get.return_value.json.return_value = {"items": [], "total_count": 0}
            self.assertEqual(self.day("2026-03-12").get_json()["commits"], [])

    def test_day_rejects_dates_outside_the_window(self):
        with patch("app.requests.get") as get:
            for date in ["", "nope", "2026-02-28", "2026-03-31"]:
                self.assertEqual(self.day(date).status_code, 400)
        get.assert_not_called()

    def test_missing_calendar_cell_is_unknown(self):
        with patch("app.requests.get") as get, self.assertLogs("app"):
            get.return_value.json.side_effect = [{"items": [], "total_count": 0}, {"total_count": 0}]
            get.return_value.text = '<td data-date="2026-03-31" data-level="0"></td>'
            data = app.test_client().get("/commit_activity?username=learner").get_json()
        self.assertIsNone(data["contribution_days"])
        self.assertIsNone(data["streak"])
        self.assertEqual(data["total_commits"], 0)

    def test_all_sources_failed(self):
        with patch("app.requests.get", side_effect=requests.Timeout()), self.assertLogs("app"):
            response = app.test_client().get("/commit_activity?username=learner")
        self.assertEqual(response.status_code, 502)

    def test_merged_pr_window_starts_at_local_midnight_before_dst(self):
        with patch("app.datetime", wraps=datetime) as clock, patch("app.requests.get") as get:
            clock.now.return_value = self.now
            get.return_value.json.side_effect = [{"items": [], "total_count": 0}, {"total_count": 3}]
            get.return_value.text = self.calendar([], "America/Toronto")
            response = app.test_client().get("/commit_activity?username=learner&timezone=America/Toronto")
        self.assertEqual(response.get_json()["merged_prs"], 3)
        self.assertIn("merged:>=2026-03-01T05:00:00Z", get.call_args_list[1].kwargs["params"]["q"])

    def test_history_batches_years_and_stops_before_the_summary_window(self):
        def user(years):
            return {f"y{year}": {"contributionCalendar": {"weeks": [{"contributionDays": [
                {"date": (datetime(year, 1, 1) + timedelta(days=i)).date().isoformat(), "contributionCount": 1}
                for i in range((datetime(year + 1, 1, 1) - datetime(year, 1, 1)).days)
            ]}]}} for year in years}

        payloads = [
            {"contributionsCollection": {"contributionYears": list(range(2026, 2018, -1))}},
            user(range(2025, 2020, -1)),
            user([2020, 2019]),
        ]
        with patch.dict("os.environ", {"GITHUB_PUBLIC_TOKEN": "fixture"}), patch(
            "app.datetime", wraps=datetime
        ) as clock, patch("contributions.requests.post") as post:
            clock.now.return_value = self.now
            post.return_value.json.side_effect = [{"data": {"user": payload}} for payload in payloads]
            client = app.test_client()
            days = client.get("/commit_activity?username=learner&part=history").get_json()
            self.assertEqual(client.get("/commit_activity?username=learner&part=history").get_json(), days)
        self.assertEqual(post.call_count, 3)
        self.assertEqual(days[0], "2019-01-01")
        # The summary covers the 365 days from 2025-04-01 through today.
        self.assertEqual(days[-1], "2025-03-31")
        self.assertEqual(len(days), (datetime(2025, 4, 1) - datetime(2019, 1, 1)).days)

    def test_history_needs_a_token_and_reports_failures(self):
        url = "/commit_activity?username=learner&part=history"
        with patch("contributions.requests.post", side_effect=requests.Timeout()) as post:
            self.assertEqual(app.test_client().get(url).status_code, 503)
            post.assert_not_called()
            with patch.dict("os.environ", {"GITHUB_PUBLIC_TOKEN": "fixture"}):
                self.assertEqual(app.test_client().get(url).status_code, 502)

    def test_incomplete_graphql_calendar_falls_back_to_public_calendar(self):
        user = {
            "history": {"contributionYears": [2026], "contributionCalendar": {"weeks": [
                {"contributionDays": [{"date": "2026-03-31", "contributionCount": 1}]}
            ]}},
            "current": {"totalCommitContributions": 1, "restrictedContributionsCount": 0},
        }
        with patch.dict("os.environ", {"GITHUB_PUBLIC_TOKEN": "fixture"}), patch(
            "app.datetime", wraps=datetime
        ) as clock, patch("contributions.requests.post") as post, patch("app.requests.get") as get, self.assertLogs("app"):
            clock.now.return_value = self.now
            post.return_value.json.return_value = {"data": {"user": user}}
            get.return_value.text = self.calendar(range(12))
            data = app.test_client().get("/commit_activity?username=learner&part=summary").get_json()
        self.assertEqual(data["streak"], 12)

    def test_summary_failure_is_not_cached(self):
        url = "/commit_activity?username=learner&part=summary"
        with patch("app.datetime", wraps=datetime) as clock, patch("app.requests.get") as get:
            clock.now.return_value = self.now
            get.side_effect = requests.Timeout()
            with self.assertLogs("app"):
                self.assertEqual(app.test_client().get(url).status_code, 502)
            get.side_effect = [Mock(text=self.calendar([0]))]
            self.assertEqual(app.test_client().get(url).get_json()["streak"], 1)

    def test_invalid_requests_never_reach_github(self):
        with patch("app.requests.get") as get:
            for query in ["", "username=", "username=not/valid", f"username={'a' * 40}",
                          "username=learner&timezone=Mars/Olympus"]:
                with self.subTest(query=query):
                    self.assertEqual(app.test_client().get(f"/commit_activity?{query}").status_code, 400)
        get.assert_not_called()

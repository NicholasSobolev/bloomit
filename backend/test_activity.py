from datetime import datetime, timedelta, timezone
from unittest import TestCase
from unittest.mock import Mock, patch

import requests

from app import app


class ActivityTests(TestCase):
    # March 31 in UTC, still March 30 in Toronto.
    now = datetime(2026, 3, 31, 2, tzinfo=timezone.utc)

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
            get.return_value.json.side_effect = [{"items": items}, {"total_count": 0}]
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
            get.return_value.json.side_effect = [{"items": items}, {"total_count": 2}]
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

    def test_failed_search_never_returns_empty_or_partial_activity(self):
        item = {"commit": {"author": {"date": self.now.isoformat()}, "message": "Practice"},
                "html_url": "https://example.com/commit"}
        page = Mock()
        page.json.return_value = {"items": [item] * 100}
        for responses in ([requests.Timeout()], [page, requests.Timeout()]):
            with self.subTest(page=len(responses)), patch("app.requests.get", side_effect=responses), self.assertLogs("app"):
                response = app.test_client().get("/commit_activity?username=learner")
                self.assertEqual(response.status_code, 502)
                self.assertIn("error", response.get_json())
                self.assertNotIn("streak", response.get_json())

    def test_merged_pr_window_starts_at_local_midnight_before_dst(self):
        with patch("app.datetime", wraps=datetime) as clock, patch("app.requests.get") as get:
            clock.now.return_value = self.now
            get.return_value.json.side_effect = [{"items": []}, {"total_count": 3}]
            response = app.test_client().get("/commit_activity?username=learner&timezone=America/Toronto")
        self.assertEqual(response.get_json()["merged_prs"], 3)
        self.assertIn("merged:>=2026-03-01T05:00:00Z", get.call_args.kwargs["params"]["q"])

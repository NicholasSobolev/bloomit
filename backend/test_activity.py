from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from unittest import TestCase
from unittest.mock import Mock, patch

import requests

from app import app


class ActivityTests(TestCase):
    # March 31 in UTC, still March 30 in Toronto.
    now = datetime(2026, 3, 31, 2, tzinfo=timezone.utc)

    def calendar(self, offsets, zone="UTC"):
        today = self.now.astimezone(ZoneInfo(zone)).date()
        return "".join(
            f'<td data-level="{4 if i in offsets else 0}" data-date="{today - timedelta(days=i)}"></td>'
            for i in range(31)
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
                client.set_cookie("bloomit_github", "fixture")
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

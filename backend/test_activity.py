from datetime import datetime, timedelta, timezone
from unittest import TestCase
from unittest.mock import patch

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

from unittest import TestCase
from unittest.mock import Mock, patch

import requests

import app as backend
from app import activity_cache, app, limiter, search_cache, TOKEN_COOKIE


class LimitTests(TestCase):
    def setUp(self):
        activity_cache.clear()
        search_cache.clear()
        limiter.reset()
        self.client = app.test_client()
        get = patch("app.requests.get", return_value=Mock(json=lambda: {"items": [], "total_count": 0}))
        self.get = get.start()
        self.addCleanup(get.stop)

    def details(self, name, **query):
        return self.client.get("/commit_activity", query_string={"username": name, "part": "details", **query})

    def test_profile_searches_are_cached_but_failures_are_not(self):
        self.get.side_effect = requests.Timeout()
        with self.assertLogs("app", level="ERROR"):
            self.client.get("/search_profiles?query=fern")
        self.get.side_effect = None
        for query in ["fern", "Fern", "fern"]:
            self.assertEqual(self.client.get(f"/search_profiles?query={query}").status_code, 200)
        self.assertEqual(self.get.call_count, 2)

    def test_signed_out_limit_spares_cached_profiles_and_other_visitors(self):
        for i in range(6):
            self.assertEqual(self.details(f"fern{i}").status_code, 200)
        calls = self.get.call_count
        blocked = self.details("fern6")
        self.assertEqual(blocked.status_code, 429)
        self.assertIn("error", blocked.get_json())
        self.assertEqual(self.details("fern0").status_code, 200)
        self.assertEqual(self.get.call_count, calls)
        other = self.client.get("/commit_activity?username=fern6&part=details",
                                environ_base={"REMOTE_ADDR": "192.0.2.1"})
        self.assertEqual(other.status_code, 200)

    def test_signed_in_visitors_use_their_own_allowance(self):
        self.client.set_cookie(TOKEN_COOKIE, "session")
        for i in range(12):
            self.assertEqual(self.details(f"fern{i}").status_code, 200)

    def test_signed_out_refresh_waits_a_minute(self):
        with patch.object(backend, "monotonic", return_value=1000) as clock:
            self.details("fern")
            calls = self.get.call_count
            self.details("fern", refresh=1)
            self.assertEqual(self.get.call_count, calls)
            clock.return_value = 1061
            self.details("fern")
            self.assertEqual(self.get.call_count, calls)
            self.details("fern", refresh=1)
            self.assertGreater(self.get.call_count, calls)

    def test_every_route_has_a_request_ceiling(self):
        statuses = [self.client.get("/auth/config").status_code for _ in range(121)]
        self.assertEqual(statuses[-2:], [200, 429])

import os
from hashlib import sha256
from unittest import TestCase
from unittest.mock import patch

import requests

from app import activity_cache, app, FRONTEND_ORIGIN, limiter, search_cache, TOKEN_COOKIE


class AuthTests(TestCase):
    def setUp(self):
        limiter.reset()
        search_cache.clear()
        self.client = app.test_client()
        self.client.environ_base["HTTP_ORIGIN"] = FRONTEND_ORIGIN

    @patch("app.requests.post")
    def test_exchange_uses_configured_callback_and_filters_response(self, post):
        callback = "https://example.org/callback"
        with patch("app.GITHUB_REDIRECT_URI", callback):
            self.assertEqual(self.client.get("/auth/config").get_json(), {"redirect_uri": callback})
            fields = {"access_token": "fixture", "token_type": "bearer", "scope": ""}
            post.return_value.json.return_value = {**fields, "extra": "unused"}
            response = self.client.post("/auth", json={"code": "sample"})
        self.assertEqual(response.get_json(), {"scope": "", "token_type": "bearer"})
        cookie = self.client.get_cookie(TOKEN_COOKIE)
        self.assertTrue(cookie.http_only)
        self.assertEqual(cookie.same_site, "Lax")
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(post.call_args.kwargs["data"]["redirect_uri"], callback)
        self.assertEqual(post.call_args.kwargs["timeout"], 10)

    @patch("app.requests.post")
    def test_exchange_errors(self, post):
        post.return_value.json.return_value = {"error": "bad_verification_code", "extra": "unused"}
        response = self.client.post("/auth", json={"code": "sample"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.get_json()), {"error"})
        post.side_effect = requests.Timeout()
        with self.assertLogs("app", level="ERROR"):
            self.assertEqual(self.client.post("/auth", json={"code": "sample"}).status_code, 502)

    @patch.dict(os.environ, GITHUB_CLIENT_ID="test-id", GITHUB_CLIENT_SECRET="test-only")
    @patch("app.requests.delete")
    def test_logout_revokes_only_presented_token(self, delete):
        self.assertEqual(self.client.post("/logout").status_code, 204)
        delete.assert_not_called()
        self.client.set_cookie(TOKEN_COOKIE, "fixture")
        response = self.client.post("/logout")
        self.assertIsNone(self.client.get_cookie(TOKEN_COOKIE))
        self.assertEqual(response.status_code, 204)
        delete.assert_called_once_with(
            "https://api.github.com/applications/test-id/token",
            auth=("test-id", "test-only"),
            json={"access_token": "fixture"},
            timeout=10,
        )

    @patch("app.requests.get")
    def test_profile_uses_cookie_and_limits_fields(self, get):
        self.assertEqual(self.client.get("/auth/user").status_code, 204)
        get.assert_not_called()
        self.client.set_cookie(TOKEN_COOKIE, "fixture")
        get.return_value.headers = {"X-OAuth-Scopes": "read:user"}
        get.return_value.json.return_value = {"login": "fern", "avatar_url": "avatar", "private": True}
        result = self.client.get("/auth/user")
        self.assertEqual(result.get_json(), {"login": "fern", "avatar_url": "avatar", "can_read_contributions": True})
        self.assertEqual(get.call_args.kwargs["headers"]["Authorization"], "Bearer fixture")

    def test_origin_restrictions(self):
        allowed = self.client.get("/auth/config")
        self.assertEqual(allowed.headers["Access-Control-Allow-Origin"], FRONTEND_ORIGIN)
        self.assertEqual(allowed.headers["Access-Control-Allow-Credentials"], "true")
        for origin in ["https://example.org", "null", ""]:
            for path in ["/auth", "/logout"]:
                response = self.client.post(path, headers={"Origin": origin})
                self.assertEqual(response.status_code, 403)
                self.assertNotIn("Access-Control-Allow-Origin", response.headers)

    @patch.dict(os.environ, GITHUB_CLIENT_ID="test-id", GITHUB_CLIENT_SECRET="test-only")
    @patch("app.requests.delete", side_effect=requests.Timeout)
    def test_logout_clears_cookie_even_on_timeout(self, delete):
        self.client.set_cookie(TOKEN_COOKIE, "fixture")
        with self.assertLogs("app", level="ERROR"):
            self.assertEqual(self.client.post("/logout").status_code, 502)
        self.assertIsNone(self.client.get_cookie(TOKEN_COOKIE))

    @patch("app.requests.get")
    def test_expired_session_clears_cookie(self, get):
        self.client.set_cookie(TOKEN_COOKIE, "fixture")
        get.return_value.status_code = 401
        self.assertEqual(self.client.get("/auth/user").status_code, 401)
        self.assertIsNone(self.client.get_cookie(TOKEN_COOKIE))

    @patch("app.requests.get")
    def test_older_session_reports_missing_contribution_scope(self, get):
        self.client.set_cookie(TOKEN_COOKIE, "fixture")
        get.return_value.headers = {}
        get.return_value.json.return_value = {"login": "fern", "avatar_url": "avatar"}
        self.assertFalse(self.client.get("/auth/user").get_json()["can_read_contributions"])

    @patch("app.requests.get", side_effect=requests.Timeout)
    def test_profile_failure_keeps_session(self, get):
        self.client.set_cookie(TOKEN_COOKIE, "fixture")
        with self.assertLogs("app", level="ERROR"):
            self.assertEqual(self.client.get("/auth/user").status_code, 502)
        self.assertIsNotNone(self.client.get_cookie(TOKEN_COOKIE))

    @patch("app.requests.delete")
    def test_logout_removes_only_that_sessions_cached_activity(self, delete):
        def key(token):
            return (sha256(token.encode()).digest(), "fern", "UTC", None, "summary")

        with patch.dict(activity_cache, {key("fixture"): (0, {}), key("other"): (0, {})}, clear=True):
            self.client.set_cookie(TOKEN_COOKIE, "fixture")
            self.client.post("/logout")
            self.assertEqual(list(activity_cache), [key("other")])

    @patch("app.requests.get")
    def test_profile_search_limits_results_and_survives_failure(self, get):
        self.assertEqual(self.client.get("/search_profiles?query=+").get_json(), {"profiles": []})
        get.assert_not_called()
        get.return_value.json.return_value = {"items": [
            {"login": f"fern{i}", "avatar_url": "avatar", "html_url": "url", "id": i} for i in range(6)
        ]}
        profiles = self.client.get("/search_profiles?query=fern&limit=50").get_json()["profiles"]
        self.assertEqual(len(profiles), 4)
        self.assertEqual(profiles[0], {"login": "fern0", "avatar_url": "avatar", "html_url": "url"})
        get.side_effect = requests.Timeout()
        with self.assertLogs("app", level="ERROR"):
            self.assertEqual(self.client.get("/search_profiles?query=moss").get_json(), {"profiles": []})

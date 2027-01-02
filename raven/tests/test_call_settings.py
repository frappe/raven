from unittest.mock import MagicMock, patch

import frappe
import requests
from frappe.tests import IntegrationTestCase

from raven.boot import boot_session
from raven.calls.flock import FlockClient, FlockError
from raven.tests.test_call_case import MEMBER, SECRET, URL, WEBHOOK_SECRET, CallTestCase

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]


class TestCallSettings(CallTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")

	def test_connection_is_required_when_enabled(self):
		for field in ("flock_url", "flock_project", "flock_secret"):
			with self.assertRaises(frappe.ValidationError):
				self.save_settings(**{field: ""})
		with self.assertRaises(frappe.ValidationError):
			self.save_settings(flock_url="flock.example.com")

	def test_webhook_registered_only_when_the_connection_changes(self):
		self.save_settings(show_year_recap=0)
		self.assertEqual(self.flock.requests, [])
		# As long as the old one, so the masked values are equal.
		for change in ({"flock_secret": SECRET[::-1]}, {"flock_project": "other"}):
			self.flock.requests.clear()
			self.save_settings(**change)
			self.assertEqual(self.flock.paths(), ["/v1/webhooks"])
		[request] = self.flock.requests
		self.assertEqual(request.headers["Authorization"], f"Bearer {SECRET[::-1]}")
		self.assertEqual(request.body["secret"], WEBHOOK_SECRET)
		self.assertTrue(request.body["url"].endswith("/api/method/raven.api.calls.flock_webhook"))

	def test_empty_webhook_secret_is_generated(self):
		self.save_settings(flock_webhook_secret="")
		self.assertEqual(len(self.flock.requests[0].body["secret"]), 64)

	def test_registration_failure_is_shown(self):
		self.flock.errors = {"/v1/webhooks": "invalid_credentials"}
		with self.assertRaisesRegex(frappe.ValidationError, "invalid_credentials"):
			self.save_settings(flock_project="other")

	def test_boot_value_follows_the_setting(self):
		for enabled in (0, 1):
			frappe.cache.hset("bootinfo", MEMBER, {"stale": True})
			self.save_settings(enable_calls=enabled)
			self.assertIsNone(frappe.cache.hget("bootinfo", MEMBER))
			bootinfo = frappe._dict()
			boot_session(bootinfo)
			self.assertEqual(bootinfo.raven_calls_enabled, enabled)


class TestFlockClient(IntegrationTestCase):
	def test_unreachable_flock_does_not_leak_the_secret(self):
		failure = requests.ConnectionError(f"failed with {SECRET}")
		with patch("raven.calls.flock.requests.post", side_effect=failure):
			try:
				FlockClient(URL, SECRET).ensure_session("room")
			except FlockError as error:
				self.assertEqual(error.code, "unreachable")
				self.assertNotIn(SECRET, frappe.get_traceback(with_context=True))
			else:
				self.fail("FlockError not raised")

	def test_answers_that_are_not_flocks(self):
		for status, body in ((200, ["list"]), (502, None), (403, {"code": "<b>html</b>"})):
			response = MagicMock(status_code=status, json=lambda body=body: body)
			with patch("raven.calls.flock.requests.post", return_value=response):
				with self.assertRaises(FlockError) as raised:
					FlockClient(URL, SECRET).ensure_session("room")
			self.assertIn(raised.exception.code, ("invalid_response", "request_failed"))

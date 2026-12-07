from contextlib import contextmanager
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime

from raven.api.account import log_out_other_devices
from raven.api.raven_mobile import NATIVE_REDIRECT_URI
from raven.boot import boot_session
from raven.raven.doctype.raven_push_token.raven_push_token import RavenPushToken

HAS_AUTH_METHOD = frappe.get_meta("OAuth Client").has_field("token_endpoint_auth_method")

USER = "test@example.com"
OTHER_USER = "test1@example.com"


def make_client(app_name):
	client = frappe.get_doc(
		{
			"doctype": "OAuth Client",
			"app_name": app_name,
			"scopes": "all openid",
			"redirect_uris": f"raven.thecommit.company: {NATIVE_REDIRECT_URI}",
			"default_redirect_uri": "raven.thecommit.company:",
			"grant_type": "Authorization Code",
			"response_type": "Code",
		}
	)
	if HAS_AUTH_METHOD:
		client.token_endpoint_auth_method = "None"
	return client.insert(ignore_permissions=True)


def make_token(user, client, access_token):
	return frappe.get_doc(
		{
			"doctype": "OAuth Bearer Token",
			"client": client.name,
			"user": user,
			"scopes": "all openid",
			"access_token": access_token,
			"refresh_token": f"refresh-{access_token}",
			"expires_in": 3600,
			"expiration_time": add_to_date(now_datetime(), days=1),
			"status": "Active",
		}
	).insert(ignore_permissions=True)


def make_push_token(user, fcm_token):
	frappe.set_user(user)
	with patch.object(RavenPushToken, "after_insert"):
		doc = frappe.get_doc(
			{"doctype": "Raven Push Token", "fcm_token": fcm_token, "environment": "Mobile"}
		).insert()
	frappe.set_user("Administrator")
	return doc


def push_tokens(user):
	return set(frappe.get_all("Raven Push Token", {"user": user}, pluck="fcm_token"))


def status(token):
	return frappe.db.get_value("OAuth Bearer Token", token.name, "status")


@contextmanager
def logout_on_password_reset(value):
	# Patched rather than stored: saving the User clears the cached System Settings mid-call.
	original = frappe.get_system_settings
	with patch(
		"frappe.get_system_settings",
		side_effect=lambda key: value if key == "logout_on_password_reset" else original(key),
	):
		yield


class TestLogOutOtherDevices(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		# Both users register push tokens below, which needs the Raven User role.
		for user in (USER, OTHER_USER):
			frappe.get_doc("User", user).add_roles("Raven User")

		self.previous_client = frappe.db.get_single_value("Raven Settings", "oauth_client")
		self.raven_client = make_client("Raven Account Test")
		self.other_client = make_client("Other Integration Test")
		frappe.db.set_single_value("Raven Settings", "oauth_client", self.raven_client.name)

		self.phone = make_token(USER, self.raven_client, "tok-phone")
		self.tablet = make_token(USER, self.raven_client, "tok-tablet")
		self.integration = make_token(USER, self.other_client, "tok-integration")
		self.other_user = make_token(OTHER_USER, self.raven_client, "tok-user1")

		make_push_token(USER, "fcm-this-device")
		make_push_token(USER, "fcm-lost-phone")
		make_push_token(OTHER_USER, "fcm-someone-else")

		# on_trash calls the push service.
		self.on_trash = patch.object(RavenPushToken, "on_trash")
		self.on_trash.start()

		frappe.set_user(USER)

	def tearDown(self):
		self.on_trash.stop()
		frappe.set_user("Administrator")
		frappe.db.set_single_value("Raven Settings", "oauth_client", self.previous_client)
		frappe.db.rollback()
		super().tearDown()

	def test_revokes_own_raven_app_tokens_only(self):
		log_out_other_devices()
		self.assertEqual(status(self.phone), "Revoked")
		self.assertEqual(status(self.tablet), "Revoked")
		# Another app's token, and another user's, are not Raven's to revoke.
		self.assertEqual(status(self.integration), "Active")
		self.assertEqual(status(self.other_user), "Active")

	def test_removes_push_tokens_but_this_devices(self):
		log_out_other_devices(keep_push_token="fcm-this-device")
		self.assertEqual(push_tokens(USER), {"fcm-this-device"})
		self.assertEqual(push_tokens(OTHER_USER), {"fcm-someone-else"})

	def test_without_an_oauth_client_only_push_tokens_go(self):
		frappe.db.set_single_value("Raven Settings", "oauth_client", None)
		log_out_other_devices(keep_push_token="fcm-this-device")
		self.assertEqual(status(self.phone), "Active")
		self.assertEqual(push_tokens(USER), {"fcm-this-device"})

	def test_boot_says_whether_password_login_is_on(self):
		original = frappe.get_system_settings
		for disabled, expected in ((0, 1), (1, 0)):
			bootinfo = frappe._dict()
			with patch(
				"frappe.get_system_settings",
				side_effect=lambda key, d=disabled: d if key == "disable_user_pass_login" else original(key),
			):
				boot_session(bootinfo)
			self.assertEqual(bootinfo.raven_password_login, expected)

	def test_boot_says_whether_the_site_forces_logout_on_password_change(self):
		for forced in (0, 1):
			with logout_on_password_reset(forced):
				bootinfo = frappe._dict()
				boot_session(bootinfo)
			self.assertEqual(bootinfo.raven_logout_on_password_reset, forced)

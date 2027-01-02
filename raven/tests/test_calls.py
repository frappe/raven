from unittest.mock import patch

import frappe

from raven.api.calls import get_live_call, join, renew
from raven.api.raven_channel import create_direct_message_channel
from raven.calls.flock import room_id
from raven.raven_channel_management.doctype.raven_call.raven_call import start_call
from raven.tests.test_call_case import (
	MEMBER,
	OUTSIDER,
	OWNER,
	READER,
	SECRET,
	SESSION,
	CallTestCase,
)

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]


class TestJoinCall(CallTestCase):
	def test_member_joins(self):
		response = join(self.private, "tab-1")

		self.assertEqual(response["call"], SESSION)
		self.assertEqual(response["channel_id"], self.private)
		self.assertEqual(response["grant"], self.flock.grant)
		ensure, grant = self.flock.requests
		self.assertEqual((ensure.path, grant.path), ("/v1/sessions/ensure", "/v1/grants"))
		self.assertEqual(grant.headers["Authorization"], f"Bearer {SECRET}")
		self.assertEqual(grant.body["actions"], ["publish_audio", "subscribe"])
		self.assertEqual(
			grant.body["display_name"],
			frappe.get_cached_value("Raven User", frappe.session.user, "full_name"),
		)
		self.assertEqual((grant.body["endpoint"], grant.body["session"]), ("tab-1", SESSION))
		call = frappe.get_doc("Raven Call", SESSION)
		self.assertEqual((call.status, call.channel_id, call.started_at), ("Live", self.private, None))

	def test_flock_sees_only_opaque_ids(self):
		join(self.private, "tab-1")
		for request in self.flock.requests:
			self.assertRegex(request.body["room"], r"^[a-zA-Z0-9_-]{1,80}$")
			self.assertNotIn(self.private, str(request.body))
			self.assertNotIn(MEMBER, str(request.body))
		channel = frappe.get_doc("Raven Channel", self.private)
		with patch.object(frappe.local, "site", "other.example.com"):
			other_site_room = room_id(channel)
		self.assertNotEqual(other_site_room, room_id(channel))

	def test_recreated_channel_gets_another_room(self):
		join(self.private.upper(), "tab-1")
		with self.as_user(OWNER):
			frappe.delete_doc("Raven Channel", self.private)
			self.make_channel("calls-private", "Private")
		join(self.private.upper(), "tab-1")
		rooms = [request.body["room"] for request in self.flock.requests]
		self.assertNotEqual(rooms[0], rooms[-1])

	def test_channel_id_in_another_case_is_the_same_channel(self):
		self.assertEqual(join(self.public.upper(), "tab-1")["channel_id"], self.public)

	def test_second_person_joins_the_same_call(self):
		join(self.public, "tab-1")
		with self.as_user(OWNER):
			join(self.public, "tab-2")
		self.assertEqual(frappe.db.count("Raven Call", {"channel_id": self.public}), 1)

	def test_two_first_joiners_at_once(self):
		start_call(SESSION, self.public, "room", 1)
		# The other request's row was not there yet when this one looked.
		exists = frappe.db.exists
		missed = lambda doctype, *args, **kwargs: (  # noqa: E731
			None if doctype == "Raven Call" else exists(doctype, *args, **kwargs)
		)
		with patch.object(frappe.db, "exists", missed):
			start_call(SESSION, self.public, "room", 1)
		self.assertEqual(frappe.db.get_value("Raven Call", SESSION, "status"), "Live")

	def assert_refused(self, channel, exception):
		with self.assertRaises(exception):
			join(channel, "tab-1")
		self.assertEqual(self.flock.requests, [])

	def test_reading_a_channel_is_not_enough_to_join(self):
		with self.as_user(READER):
			self.assertIsNone(get_live_call(self.public))
			self.assert_refused(self.public, frappe.PermissionError)

	def test_outsider_cannot_join(self):
		with self.as_user(OUTSIDER):
			self.assert_refused(self.public, frappe.PermissionError)
			self.assert_refused(self.private, frappe.PermissionError)

	def test_direct_message_allowed_but_not_with_self(self):
		join(create_direct_message_channel(OWNER), "tab-1")
		self.flock.requests.clear()
		self.assert_refused(create_direct_message_channel(MEMBER), frappe.PermissionError)

	def test_direct_message_with_a_bot_refused(self):
		channel = create_direct_message_channel(OWNER)
		frappe.db.set_value("Raven User", OWNER, "type", "Bot")
		frappe.cache.delete_value(f"raven:channel_members:{channel}")
		self.assert_refused(channel, frappe.PermissionError)

	def test_thread_refused(self):
		message = frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": self.public,
				"message_type": "Text",
				"text": "A thread",
			}
		).insert()
		thread = frappe.get_doc(
			{
				"doctype": "Raven Channel",
				"channel_name": message.name,
				"type": "Private",
				"is_thread": 1,
				"workspace": self.workspace.name,
			}
		)
		thread.name = message.name
		thread.insert()
		self.assert_refused(thread.name, frappe.PermissionError)

	def test_archived_channel_refused(self):
		with self.as_user(OWNER):
			channel = frappe.get_doc("Raven Channel", self.public)
			channel.is_archived = 1
			channel.save()
		self.assert_refused(self.public, frappe.PermissionError)

	def test_refused_when_calls_are_off(self):
		join(self.public, "tab-1")
		self.joined(MEMBER, "one")
		with self.as_user("Administrator"):
			self.save_settings(enable_calls=0)
		self.flock.requests.clear()
		self.assert_refused(self.public, frappe.PermissionError)
		self.assertIsNone(get_live_call(self.public))

	def test_invalid_endpoint_refused(self):
		with self.assertRaises(frappe.ValidationError):
			join(self.public, "not valid!")

	def test_no_call_is_recorded_when_flock_fails(self):
		for path, code in (
			("/v1/sessions/ensure", "session_ending"),
			("/v1/grants", "invalid_credentials"),
		):
			self.flock.errors = {path: code}
			with self.assertRaises(frappe.ValidationError):
				join(self.public, "tab-1")
		self.assertFalse(frappe.db.exists("Raven Call", SESSION))

	def test_wrong_project_refused(self):
		self.flock.project = "someone-else"
		with self.assertRaises(frappe.ValidationError):
			join(self.public, "tab-1")


class TestRenewCall(CallTestCase):
	def setUp(self):
		super().setUp()
		join(self.private, "tab-1")
		self.flock.requests.clear()

	def test_renews_the_same_session(self):
		response = renew(SESSION, "tab-1")
		self.assertEqual(self.flock.paths(), ["/v1/grants"])
		body = self.flock.requests[0].body
		self.assertEqual((body["session"], body["incarnation"]), (SESSION, 1))
		self.assertEqual((response["call"], response["channel_id"]), (SESSION, self.private))

	def test_refused_after_the_call_ended(self):
		self.send_event("room_ended")
		with self.assertRaises(frappe.ValidationError) as refused:
			renew(SESSION, "tab-1")
		# The web app stops renewing on 410.
		self.assertEqual(refused.exception.http_status_code, 410)
		self.assertEqual(self.flock.requests, [])

	def test_refused_when_flock_has_moved_on(self):
		self.flock.errors = {"/v1/grants": "scope_mismatch"}
		with self.assertRaisesRegex(frappe.ValidationError, "has ended"):
			renew(SESSION, "tab-1")

	def test_refused_after_removal_from_the_channel(self):
		with self.as_user("Administrator"):
			member = frappe.db.get_value(
				"Raven Channel Member", {"channel_id": self.private, "user_id": MEMBER}
			)
			frappe.delete_doc("Raven Channel Member", member)
		with self.assertRaises(frappe.PermissionError):
			renew(SESSION, "tab-1")
		self.assertEqual(self.flock.requests, [])

from unittest.mock import patch

import frappe

from raven.api.calls import get_live_call, join
from raven.raven_channel_management.doctype.raven_call.raven_call import summary_text
from raven.tests.test_call_case import MEMBER, OUTSIDER, OWNER, READER, SESSION, CallTestCase

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]


class TestCallVisibility(CallTestCase):
	def setUp(self):
		super().setUp()
		join(self.public, "tab-1")

	def test_live_call_needs_someone_in_it(self):
		self.assertIsNone(get_live_call(self.public))
		self.joined(MEMBER, "one")
		live = get_live_call(self.public)
		self.assertEqual((live["call"], live["channel_id"]), (SESSION, self.public))
		self.assertEqual(live["participants"], [{"user": MEMBER, "connection": "one"}])
		self.left("one")
		self.assertIsNone(get_live_call(self.public))

	def test_readers_see_the_call_and_outsiders_do_not(self):
		self.joined(MEMBER, "one")
		with self.as_user(READER):
			self.assertEqual(get_live_call(self.public)["call"], SESSION)
		with self.as_user(OUTSIDER), self.assertRaises(frappe.PermissionError):
			get_live_call(self.public)

	def assert_visible_to(self, *users):
		for user in (OWNER, MEMBER, READER, OUTSIDER):
			with self.as_user(user):
				visible = user in users
				call = frappe.get_doc("Raven Call", SESSION)
				self.assertEqual(call.has_permission("read"), visible, user)
				self.assertEqual(frappe.get_list("Raven Call", pluck="name"), [SESSION] if visible else [])

	def test_public_call_follows_the_channel(self):
		self.assert_visible_to(OWNER, MEMBER, READER)

	def test_private_call_follows_the_channel(self):
		frappe.db.set_value("Raven Call", SESSION, "channel_id", self.private)
		self.assert_visible_to(OWNER, MEMBER)

	def test_users_cannot_change_calls(self):
		call = frappe.get_doc("Raven Call", SESSION)
		for permission in ("write", "create", "delete"):
			self.assertFalse(call.has_permission(permission))

	def test_channel_with_a_call_can_be_deleted(self):
		self.joined(MEMBER, "one")
		with self.as_user(OWNER):
			frappe.delete_doc("Raven Channel", self.public)
		self.assertFalse(frappe.db.exists("Raven Call", SESSION))
		self.assertFalse(frappe.db.exists("Raven Call Participant", {"parent": SESSION}))
		self.left("one")

	def test_participant_can_be_deleted_from_raven(self):
		self.joined(MEMBER, "one")
		with self.as_user("Administrator"):
			frappe.delete_doc("Raven User", MEMBER)
		self.send_event("room_ended")
		self.assertEqual(frappe.db.get_value("Raven Call", SESSION, "status"), "Ended")


class TestFlockWebhook(CallTestCase):
	def setUp(self):
		super().setUp()
		join(self.public, "tab-1")

	def assert_rejected(self, **event):
		with self.assertRaises(frappe.PermissionError):
			self.joined(MEMBER, "one", **event)
		self.assertIsNone(get_live_call(self.public))

	def test_bad_requests_rejected(self):
		self.assert_rejected(signature="0" * 64)
		self.assert_rejected(signature="")
		self.assert_rejected(signature="é")
		self.assert_rejected(secret="another secret")
		self.assert_rejected(age=121)
		self.assert_rejected(age=-130)
		self.assert_rejected(project="someone-else")

	def test_rejected_without_a_webhook_secret(self):
		with patch("raven.calls.settings.CallSettings.webhook_secret", None):
			self.assert_rejected(secret="")

	def test_unknown_events_and_sessions_are_ignored(self):
		self.send_event("lobby_waiting")
		self.send_event("room_started")
		self.joined(MEMBER, "one", session="b" * 64)
		self.send_event("participant_joined", subject="stranger", connection="two")
		self.left("never-joined")
		self.assertIsNone(get_live_call(self.public))

	def test_repeated_join_and_leave(self):
		for _attempt in range(2):
			self.joined(MEMBER, "one")
		self.assertEqual(len(get_live_call(self.public)["participants"]), 1)
		self.left("one", timestamp="2027-01-01T10:01:00+00:00")
		self.left("one", timestamp="2027-01-01T10:09:00+00:00")
		self.joined(MEMBER, "one")
		rows = frappe.get_doc("Raven Call", SESSION).participants
		self.assertEqual(len(rows), 1)
		self.assertEqual((rows[0].left_at - rows[0].joined_at).total_seconds(), 60)

	def test_one_user_in_two_tabs(self):
		self.joined(MEMBER, "one")
		self.joined(MEMBER, "two")
		self.left("one")
		self.assertEqual(
			get_live_call(self.public)["participants"], [{"user": MEMBER, "connection": "two"}]
		)

	def test_end_posts_one_message(self):
		self.joined(MEMBER, "one")
		self.joined(OWNER, "two", timestamp="2027-01-01T10:02:00+00:00")
		self.joined(MEMBER, "three", timestamp="2027-01-01T10:03:00+00:00")
		for connection in ("one", "two", "three"):
			self.left(connection, timestamp="2027-01-01T10:12:00+00:00")
		for _attempt in range(2):
			self.send_event("room_ended", timestamp="2027-01-01T10:20:00+00:00")

		[(text, payload)] = self.summaries(self.public)
		self.assertEqual(text, "Call ended, 12 min, 2 people.")
		self.assertEqual(
			payload,
			{"event": "call_ended", "call": SESSION, "duration": 720, "participants": [MEMBER, OWNER]},
		)

	def test_end_closes_open_rows(self):
		self.joined(MEMBER, "one")
		self.send_event("room_ended", timestamp="2027-01-01T10:05:00+00:00")
		call = frappe.get_doc("Raven Call", SESSION)
		self.assertEqual(call.status, "Ended")
		self.assertEqual(call.ended_at, call.participants[0].left_at)
		self.assertIsNone(get_live_call(self.public))
		self.assertEqual(self.summaries(self.public)[0][1]["duration"], 300)

	def test_no_message_when_nobody_joined(self):
		self.send_event("room_ended")
		self.assertEqual(frappe.db.get_value("Raven Call", SESSION, "status"), "Ended")
		self.assertEqual(self.summaries(self.public), [])

	def test_nobody_joins_an_ended_call(self):
		self.send_event("room_ended")
		self.joined(MEMBER, "one")
		self.assertEqual(frappe.get_doc("Raven Call", SESSION).participants, [])

	def test_realtime_event_has_the_full_state(self):
		with patch("frappe.publish_realtime") as publish:
			self.joined(MEMBER, "one")
			self.joined(MEMBER, "one")
			state = get_live_call(self.public)
			self.send_event("room_ended")
		events = [call for call in publish.call_args_list if call.args[0] == "raven_call_updated"]
		self.assertEqual(
			[event.args[1] for event in events],
			[{"channel_id": self.public, "call": state}, {"channel_id": self.public, "call": None}],
		)
		for event in events:
			self.assertEqual(
				event.kwargs, {"doctype": "Raven Channel", "docname": self.public, "after_commit": True}
			)

	def test_summary_text(self):
		self.assertEqual(summary_text(5, 1), "Call ended, 1 min, 1 person.")
		self.assertEqual(summary_text(3900, 4), "Call ended, 1 hr 5 min, 4 people.")

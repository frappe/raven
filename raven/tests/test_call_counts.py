from contextlib import contextmanager
from unittest.mock import patch

import frappe

from raven.api.calls import get_live_call, get_live_call_counts, join
from raven.raven_channel_management.doctype.raven_call.raven_call import (
	end_if_live,
	end_missed_calls,
	start_call,
)
from raven.tests.test_call_case import MEMBER, OUTSIDER, OWNER, READER, SESSION, CallTestCase
from raven.utils import get_channel_members

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]

NEWER_SESSION = "b" * 64


class TestCallCounts(CallTestCase):
	def setUp(self):
		super().setUp()
		join(self.public, "tab-1")

	@contextmanager
	def count_events(self):
		"""Collects the events as (user, people), and checks the rest of each one."""
		events = []
		with patch("frappe.publish_realtime") as publish:
			yield events
		for call in publish.call_args_list:
			if call.args[0] != "raven_call_count_updated":
				continue
			user, people = call.kwargs.get("user"), call.args[1]["people"]
			self.assertEqual(call.args[1], {"channel_id": self.public, "people": people})
			self.assertEqual(call.kwargs, {"user": user, "after_commit": True})
			events.append((user, people))

	def assert_sent_to_members(self, events, *counts):
		self.assertCountEqual(events, [(user, people) for people in counts for user in (OWNER, MEMBER)])

	def test_count_follows_join_leave_and_end(self):
		self.assertEqual(get_live_call_counts(), {})
		with self.count_events() as events:
			self.joined(MEMBER, "one")
			self.assertEqual(get_live_call_counts(), {self.public: 1})
			self.joined(OWNER, "two")
			self.assertEqual(get_live_call_counts(), {self.public: 2})
			self.left("two")
			self.assertEqual(get_live_call_counts(), {self.public: 1})
			self.send_event("room_ended")
			self.assertEqual(get_live_call_counts(), {})
		self.assert_sent_to_members(events, 1, 2, 1, 0)

	def test_no_event_when_an_empty_call_ends(self):
		self.joined(MEMBER, "one")
		with self.count_events() as events:
			self.left("one")
			self.assertEqual(get_live_call_counts(), {})
			self.send_event("room_ended")
		self.assert_sent_to_members(events, 0)

	def test_two_tabs_count_once(self):
		self.joined(MEMBER, "one")
		with self.count_events() as events:
			self.joined(MEMBER, "two")
			self.assertEqual(get_live_call_counts(), {self.public: 1})
			self.left("one")
			self.assertEqual(get_live_call_counts(), {self.public: 1})
		self.assertEqual(events, [])

	def test_non_members_get_nothing(self):
		with self.count_events() as events:
			self.joined(MEMBER, "one")
		self.assert_sent_to_members(events, 1)
		with self.as_user(READER):
			self.assertIsNotNone(get_live_call(self.public))
			self.assertEqual(get_live_call_counts(), {})
		with self.as_user(OUTSIDER):
			self.assertEqual(get_live_call_counts(), {})

	def test_needs_the_raven_role(self):
		with self.as_user("Guest"), self.assertRaises(frappe.PermissionError):
			get_live_call_counts()

	def test_no_event_for_bots_and_disabled_users(self):
		for values in ({"type": "Bot"}, {"enabled": 0}):
			with self.subTest(values):
				# Cached before the change.
				self.assertIn(OWNER, get_channel_members(self.public))
				frappe.db.set_value("Raven User", OWNER, values)
				with self.count_events() as events:
					self.joined(MEMBER, "one")
					self.left("one")
				self.assertEqual(events, [(MEMBER, 1), (MEMBER, 0)])
				frappe.db.set_value("Raven User", OWNER, {"type": "User", "enabled": 1})
				frappe.db.delete("Raven Call Participant", {"parent": SESSION})

	def test_nothing_when_calls_are_off(self):
		self.joined(MEMBER, "one")
		with self.as_user("Administrator"):
			self.save_settings(enable_calls=0)
		self.assertEqual(get_live_call_counts(), {})

	def test_archived_channel_left_out(self):
		self.joined(MEMBER, "one")
		frappe.db.set_value("Raven Channel", self.public, "is_archived", 1)
		self.assertEqual(get_live_call_counts(), {})

	def test_late_events_of_an_old_call(self):
		self.joined(MEMBER, "one")
		start_call(NEWER_SESSION, self.public, "room", 2)
		self.assertEqual(get_live_call_counts(), {})
		self.joined(MEMBER, "two", session=NEWER_SESSION)
		with self.count_events() as events:
			self.send_event("room_ended")
		self.assertEqual(events, [])
		self.assertEqual(get_live_call_counts(), {self.public: 1})

	def test_call_whose_last_event_got_lost(self):
		self.joined(MEMBER, "one")
		frappe.db.set_value("Raven Call", SESSION, "modified", "2020-01-01", update_modified=False)
		live = {self.public: 1}
		for status, error, counts in (
			("active", None, live),
			("active", "unreachable", live),
			("ended", None, {}),
			("active", "not_found", {}),
		):
			with self.subTest(status=status, error=error):
				frappe.db.savepoint("before_job")
				self.flock.session_status = status
				self.flock.errors = {"/v1/sessions/get": error} if error else {}
				end_missed_calls()
				self.assertEqual(get_live_call_counts(), counts)
				frappe.db.rollback(save_point="before_job")

	def test_call_deleted_during_the_hourly_job(self):
		end_if_live("deleted")

	def test_one_query_for_any_number_of_channels(self):
		start_call(NEWER_SESSION, self.private, "room", 1)
		self.joined(MEMBER, "one")
		self.joined(OWNER, "two", session=NEWER_SESSION)
		get_live_call_counts()
		with self.assertQueryCount(1):
			counts = get_live_call_counts()
		self.assertEqual(counts, {self.public: 1, self.private: 1})

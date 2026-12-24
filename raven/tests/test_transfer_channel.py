from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from raven.api.raven_channel import transfer_channel_to_workspace
from raven.channel_transfer import unsubscribe_from_topics
from raven.utils import (
	delete_channel_members_cache,
	delete_workspace_members_cache,
	get_workspace_members,
)

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]

MOVER = "test@example.com"
# A member of neither workspace.
OUTSIDER = "test1@example.com"


class TestTransferChannel(IntegrationTestCase):
	def setUp(self):
		for email in (MOVER, OUTSIDER):
			frappe.get_doc("User", email).add_roles("Raven User")
		frappe.set_user(MOVER)

		# The creator of a workspace is its admin.
		self.ws_a = self._make_workspace("TC Workspace A")
		self.ws_b = self._make_workspace("TC Workspace B")
		self.channel = self._make_channel("tc-channel", self.ws_a.name)

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		frappe.clear_cache()

	def _make_workspace(self, name):
		return frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": name, "type": "Public"}
		).insert()

	def _make_channel(self, name, workspace, channel_type="Private"):
		return frappe.get_doc(
			{"doctype": "Raven Channel", "channel_name": name, "type": channel_type, "workspace": workspace}
		).insert()

	def _make_thread(self):
		"""A thread is a channel named after the message that started it."""
		message = frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": self.channel.name,
				"message_type": "Text",
				"text": "root",
			}
		).insert(ignore_permissions=True)
		return frappe.get_doc(
			{
				"doctype": "Raven Channel",
				"channel_name": message.name,
				"type": "Private",
				"is_thread": 1,
				"workspace": self.ws_a.name,
			}
		).insert(ignore_permissions=True)

	def _make_admin(self, email, workspace):
		frappe.get_doc(
			{"doctype": "Raven Workspace Member", "workspace": workspace, "user": email, "is_admin": 1}
		).insert(ignore_permissions=True)
		delete_workspace_members_cache(workspace)

	def _add_member(self, user, channel=None):
		return frappe.get_doc(
			{"doctype": "Raven Channel Member", "channel_id": channel or self.channel.name, "user_id": user}
		).insert(ignore_permissions=True)

	def _is_member(self, user, channel=None):
		return bool(
			frappe.db.exists(
				"Raven Channel Member", {"channel_id": channel or self.channel.name, "user_id": user}
			)
		)

	def _is_in_target_workspace(self, user):
		return bool(
			frappe.db.exists("Raven Workspace Member", {"workspace": self.ws_b.name, "user": user})
		)

	def _disable(self, user):
		frappe.db.set_value("Raven User", user, "enabled", 0)
		delete_channel_members_cache(self.channel.name)

	def _system_messages(self, json_filter):
		return frappe.get_all(
			"Raven Message",
			filters={"channel_id": self.channel.name, "message_type": "System", "json": json_filter},
			fields=["text", "json"],
		)

	def _channel_workspace(self, channel=None):
		return frappe.db.get_value("Raven Channel", channel or self.channel.name, "workspace")

	def _refusal(self, channel_id):
		with self.assertRaises(frappe.PermissionError) as refused:
			transfer_channel_to_workspace(channel_id, self.ws_b.name)
		return str(refused.exception)

	def _become_outside_admin(self):
		"""An admin of both workspaces who is a member of no channel."""
		self._make_admin(OUTSIDER, self.ws_a.name)
		self._make_admin(OUTSIDER, self.ws_b.name)
		frappe.set_user(OUTSIDER)

	def _refused_as_admin_of(self, workspace):
		# Public, so the refusal is about the workspaces alone.
		public = self._make_channel("tc-public", self.ws_a.name, "Public")
		self._make_admin(OUTSIDER, workspace)
		frappe.set_user(OUTSIDER)
		with self.assertRaises(frappe.PermissionError):
			transfer_channel_to_workspace(public.name, self.ws_b.name)

	def test_moves_channel_workspace_field(self):
		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		# Under the same ID.
		self.assertEqual(self._channel_workspace(), self.ws_b.name)

	def test_admin_of_the_source_alone_is_refused(self):
		self._refused_as_admin_of(self.ws_a.name)

	def test_admin_of_the_target_alone_is_refused(self):
		self._refused_as_admin_of(self.ws_b.name)

	def test_non_admin_learns_nothing_about_the_target(self):
		# A name clash and a missing workspace both read as a permission error.
		self._make_channel("tc-channel", self.ws_b.name)
		frappe.set_user(OUTSIDER)
		with self.assertRaises(frappe.PermissionError):
			transfer_channel_to_workspace(self.channel.name, self.ws_b.name)
		with self.assertRaises(frappe.PermissionError):
			transfer_channel_to_workspace(self.channel.name, "TC No Such Workspace")

	def test_unknown_channel_reads_as_a_permission_error(self):
		frappe.set_user(OUTSIDER)
		with self.assertRaises(frappe.PermissionError):
			transfer_channel_to_workspace("tc-no-such-channel", self.ws_b.name)

	def test_non_member_admin_cannot_move_a_private_channel(self):
		self._become_outside_admin()

		# Refused like a channel that does not exist: a private channel is hidden from them.
		self.assertEqual(self._refusal(self.channel.name), self._refusal("tc-no-such-channel"))
		self.assertEqual(self._channel_workspace(), self.ws_a.name)

	def test_non_member_admin_can_move_a_public_channel(self):
		public = self._make_channel("tc-public", self.ws_a.name, "Public")
		self._become_outside_admin()

		transfer_channel_to_workspace(public.name, self.ws_b.name)

		self.assertEqual(self._channel_workspace(public.name), self.ws_b.name)

	def test_rejects_open_channel(self):
		open_channel = self._make_channel("tc-open", self.ws_a.name, "Open")
		with self.assertRaises(frappe.ValidationError):
			transfer_channel_to_workspace(open_channel.name, self.ws_b.name)

	def test_rejects_same_workspace(self):
		with self.assertRaises(frappe.ValidationError):
			transfer_channel_to_workspace(self.channel.name, self.ws_a.name)

	def test_rejects_name_collision_in_target(self):
		self._make_channel("tc-channel", self.ws_b.name)
		with self.assertRaises(frappe.ValidationError):
			transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

	def test_name_can_be_reused_in_source_after_move(self):
		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		again = self._make_channel("tc-channel", self.ws_a.name)

		self.assertNotEqual(again.name, self.channel.name)
		self.assertEqual(again.workspace, self.ws_a.name)

	def test_child_threads_follow_to_target(self):
		thread = self._make_thread()

		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		self.assertEqual(self._channel_workspace(thread.name), self.ws_b.name)

	def test_member_not_in_target_is_dropped_when_not_adding(self):
		self._add_member(OUTSIDER)

		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		self.assertFalse(self._is_member(OUTSIDER))

	def test_member_not_in_target_is_added_to_workspace_when_opted_in(self):
		self._add_member(OUTSIDER)

		transfer_channel_to_workspace(
			self.channel.name, self.ws_b.name, add_missing_members_to_workspace=True
		)

		self.assertTrue(self._is_in_target_workspace(OUTSIDER))
		self.assertTrue(self._is_member(OUTSIDER))

	def test_disabled_member_not_in_target_is_removed(self):
		self._add_member(OUTSIDER)
		self._disable(OUTSIDER)

		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		self.assertFalse(self._is_member(OUTSIDER))

	def test_disabled_member_not_in_target_is_added_when_opted_in(self):
		self._add_member(OUTSIDER)
		self._disable(OUTSIDER)

		transfer_channel_to_workspace(
			self.channel.name, self.ws_b.name, add_missing_members_to_workspace=True
		)

		self.assertTrue(self._is_in_target_workspace(OUTSIDER))

	def test_stale_workspace_cache_does_not_keep_a_member(self):
		self._add_member(OUTSIDER)
		# A cache that wrongly lists them in the target workspace.
		cached = {**get_workspace_members(self.ws_b.name), OUTSIDER: {"user": OUTSIDER, "is_admin": 0}}
		frappe.cache().set_value(f"raven:workspace_members:{self.ws_b.name}", cached)

		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		self.assertFalse(self._is_member(OUTSIDER))

	def test_removed_member_loses_the_channel_threads(self):
		thread = self._make_thread()
		self._add_member(OUTSIDER)
		self._add_member(OUTSIDER, thread.name)

		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		self.assertFalse(self._is_member(OUTSIDER, thread.name))
		# The mover is in the target workspace and keeps the thread.
		self.assertTrue(self._is_member(MOVER, thread.name))

	def test_removed_member_is_unsubscribed_from_pushes(self):
		thread = self._make_thread()
		self._add_member(OUTSIDER)
		self._add_member(OUTSIDER, thread.name)

		with patch("frappe.enqueue") as enqueue:
			transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		# In a job after the commit: each row is a request to the push service,
		# and a move that rolls back must leave the subscriptions alone.
		job = next(call for call in enqueue.call_args_list if call.args == (unsubscribe_from_topics,))
		self.assertTrue(job.kwargs["enqueue_after_commit"])
		with patch("raven.channel_transfer.unsubscribe_user_to_topic") as unsubscribe:
			unsubscribe_from_topics(job.kwargs["subscriptions"])
		unsubscribed = {call.args for call in unsubscribe.call_args_list}
		self.assertEqual(unsubscribed, {(self.channel.name, OUTSIDER), (thread.name, OUTSIDER)})

	def test_another_member_becomes_admin_when_the_only_admin_is_removed(self):
		only_admin = self._add_member(OUTSIDER)
		frappe.db.set_value("Raven Channel Member", only_admin.name, "is_admin", 1)
		frappe.db.set_value(
			"Raven Channel Member", {"channel_id": self.channel.name, "user_id": MOVER}, "is_admin", 0
		)

		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		admins = frappe.get_all(
			"Raven Channel Member", {"channel_id": self.channel.name, "is_admin": 1}, pluck="user_id"
		)
		self.assertEqual(admins, [MOVER])

	def test_dropping_members_posts_no_system_message(self):
		# They lose access with the move; nobody "left" or was "removed".
		self._add_member(OUTSIDER)
		others = ["not like", "%channel_moved%"]
		before = len(self._system_messages(others))

		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		self.assertEqual(before, len(self._system_messages(others)))

	def test_move_posts_one_system_message(self):
		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		messages = self._system_messages(["like", "%channel_moved%"])
		self.assertEqual(len(messages), 1)
		self.assertEqual(frappe.parse_json(messages[0].json).moved_by, MOVER)

	def test_system_message_shows_workspace_names(self):
		# A workspace's name can differ from its ID.
		frappe.db.set_value("Raven Workspace", self.ws_b.name, "workspace_name", "TC Renamed B")

		transfer_channel_to_workspace(self.channel.name, self.ws_b.name)

		message = self._system_messages(["like", "%channel_moved%"])[0]
		payload = frappe.parse_json(message.json)
		self.assertEqual(
			(payload.from_workspace, payload.to_workspace), ("TC Workspace A", "TC Renamed B")
		)
		# Clients that do not know the event render `text` alone.
		self.assertIn("moved this channel from TC Workspace A to TC Renamed B.", message.text)

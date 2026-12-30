import json
from unittest.mock import patch

import frappe
from frappe.core.doctype.user.user import rewrite_owner_fields
from frappe.tests import IntegrationTestCase

from raven.api.raven_channel import create_direct_message_channel
from raven.api.reactions import react
from raven.raven.doctype.raven_user.raven_user import rewrite_user_id_in_messages


class TestUserMerge(IntegrationTestCase):
	def setUp(self):
		self.no_indexing = patch("frappe.search.sqlite_search.update_doc_index")
		self.no_indexing.start()
		self.old_user = self.make_raven_user("old")
		self.new_user = self.make_raven_user("new")
		self.third_user = self.make_raven_user("third")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		self.no_indexing.stop()

	def make_raven_user(self, label: str) -> str:
		return (
			frappe.get_doc(
				{
					"doctype": "User",
					"email": f"merge-{label}-{frappe.generate_hash(length=6)}@example.com",
					"first_name": label.title(),
					"send_welcome_email": 0,
					"roles": [{"role": "Raven User"}],
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def post(self, author: str, channel: str, text: str) -> str:
		frappe.set_user(author)
		message = frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": channel,
				"message_type": "Text",
				"text": text,
			}
		).insert()
		frappe.set_user("Administrator")
		return message.name

	def direct_message(self, author: str, peer: str) -> str:
		frappe.set_user(author)
		channel = create_direct_message_channel(peer)
		frappe.set_user("Administrator")
		return channel

	def react_as(self, user: str, message: str):
		frappe.set_user(user)
		react(message, "👍")
		frappe.set_user("Administrator")

	def members(self, channel: str) -> list[str]:
		merged_users = [self.old_user, self.new_user, self.third_user]
		return sorted(
			frappe.get_all(
				"Raven Channel Member",
				{"channel_id": channel, "user_id": ("in", merged_users)},
				pluck="user_id",
			)
		)

	def test_merging_users_moves_raven_data_to_the_target(self):
		workspace = frappe.get_doc(
			{
				"doctype": "Raven Workspace",
				"workspace_name": "Merge Workspace",
				"type": "Public",
			}
		).insert()
		for user in (self.old_user, self.new_user):
			frappe.get_doc(
				{
					"doctype": "Raven Workspace Member",
					"workspace": workspace.name,
					"user": user,
				}
			).insert()
		shared_channel = frappe.get_doc(
			{
				"doctype": "Raven Channel",
				"channel_name": "merge-shared",
				"workspace": workspace.name,
			}
		).insert()
		shared_channel.add_members([self.old_user, self.new_user])
		frappe.db.set_value(
			"Raven Channel Member",
			{"channel_id": shared_channel.name, "user_id": self.old_user},
			"is_admin",
			1,
		)

		old_dm_with_third = self.direct_message(self.old_user, self.third_user)
		new_dm_with_third = self.direct_message(self.new_user, self.third_user)
		dm_between_them = self.direct_message(self.old_user, self.new_user)

		channel_message = self.post(self.old_user, shared_channel.name, "from the old account")
		old_dm_message = self.post(self.old_user, old_dm_with_third, "old to third")
		new_dm_message = self.post(self.new_user, new_dm_with_third, "new to third")
		note_to_self = self.post(self.old_user, dm_between_them, "old to new")
		self.react_as(self.old_user, channel_message)
		self.react_as(self.new_user, channel_message)

		frappe.rename_doc("User", self.old_user, self.new_user, merge=True, force=True)
		rewrite_owner_fields(self.old_user, self.new_user)
		rewrite_user_id_in_messages(self.old_user, self.new_user)

		self.assertFalse(frappe.db.exists("Raven User", self.old_user))
		self.assertEqual(frappe.db.get_value("Raven User", self.new_user, "user"), self.new_user)

		self.assertEqual(self.members(shared_channel.name), [self.new_user])
		self.assertTrue(
			frappe.db.get_value(
				"Raven Channel Member",
				{"channel_id": shared_channel.name, "user_id": self.new_user},
				"is_admin",
			)
		)
		self.assertEqual(
			frappe.get_all(
				"Raven Workspace Member",
				{
					"workspace": workspace.name,
					"user": ("in", [self.old_user, self.new_user]),
				},
				pluck="user",
			),
			[self.new_user],
		)

		self.assertFalse(frappe.db.exists("Raven Channel", old_dm_with_third))
		self.assertEqual(
			sorted(frappe.get_all("Raven Message", {"channel_id": new_dm_with_third}, pluck="name")),
			sorted([old_dm_message, new_dm_message]),
		)
		self.assertEqual(self.members(new_dm_with_third), sorted([self.new_user, self.third_user]))

		self_dm = frappe.get_doc("Raven Channel", dm_between_them)
		self.assertTrue(self_dm.is_self_message)
		self.assertEqual((self_dm.dm_user_1, self_dm.dm_user_2), (self.new_user, self.new_user))
		self.assertEqual(self_dm.channel_name, f"{self.new_user} _ {self.new_user}")
		self.assertEqual(self.members(dm_between_them), [self.new_user])
		self.assertEqual(
			frappe.db.get_value("Raven Message", note_to_self, "channel_id"),
			dm_between_them,
		)

		self.assertEqual(
			frappe.get_all(
				"Raven Message",
				{"name": ("in", [channel_message, old_dm_message, note_to_self])},
				pluck="owner",
			),
			[self.new_user] * 3,
		)
		reactions = json.loads(
			frappe.db.get_value("Raven Message", channel_message, "message_reactions")
		)
		self.assertEqual(reactions["👍"]["users"], [self.new_user])
		self.assertEqual(reactions["👍"]["count"], 1)

	def test_merging_a_user_without_raven_leaves_messages_alone(self):
		frappe.delete_doc("Raven User", self.old_user, ignore_permissions=True)
		with patch("frappe.enqueue") as enqueue:
			frappe.rename_doc("User", self.old_user, self.new_user, merge=True, force=True)
		enqueued = [call.args[0] for call in enqueue.call_args_list if call.args]
		self.assertNotIn(rewrite_user_id_in_messages, enqueued)

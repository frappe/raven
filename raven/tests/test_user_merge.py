import json
from unittest.mock import MagicMock, patch

import frappe
from frappe.core.doctype.user.user import rewrite_owner_fields
from frappe.tests import IntegrationTestCase

from raven.api.raven_channel import create_direct_message_channel
from raven.api.reactions import react
from raven.raven.doctype.raven_user.merge import merge_raven_users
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

	def react_with_custom_emoji_as(self, user: str, message: str, emoji_name: str):
		frappe.set_user(user)
		react(message, "/files/party.png", is_custom=True, emoji_name=emoji_name)
		frappe.set_user("Administrator")

	def mention_and_save_as(self, users: list[str], message: str):
		for user in users:
			self.add_child_row("Raven Message", message, "mentions", "Raven Mention", user=user)
		frappe.db.set_value("Raven Message", message, "_liked_by", json.dumps(users))

	def rename_user(self, new: str, merge: bool):
		with patch("frappe.enqueue") as enqueue:
			frappe.rename_doc("User", self.old_user, new, merge=merge, force=True)
		self.run_enqueued_rewrite(enqueue)

	def run_enqueued_rewrite(self, enqueue: MagicMock):
		[job] = [call for call in enqueue.call_args_list if call.args == (rewrite_user_id_in_messages,)]
		queue_options = ("queue", "timeout", "enqueue_after_commit")
		rewrite_user_id_in_messages(
			**{name: value for name, value in job.kwargs.items() if name not in queue_options}
		)

	def store_users_in_reverse_order_and_title_case(self, channel: str):
		first_user, second_user = frappe.db.get_value(
			"Raven Channel", channel, ["dm_user_1", "dm_user_2"]
		)
		frappe.db.set_value(
			"Raven Channel",
			channel,
			{"dm_user_1": second_user.title(), "dm_user_2": first_user.title()},
		)

	def make_channel_admin(self, channel: str, user: str):
		frappe.db.set_value(
			"Raven Channel Member", {"channel_id": channel, "user_id": user}, "is_admin", 1
		)

	def group_and_pin_for_third_user(self, channel: str):
		third_user = frappe.get_doc("Raven User", self.third_user)
		third_user.append("channel_groups", {"group_name": "People"})
		third_user.append("grouped_channels", {"channel_id": channel, "channel_group": "People"})
		third_user.append("pinned_channels", {"channel_id": channel})
		third_user.save(ignore_permissions=True)

	def add_channel_recipient(self, channel: str, variable_type: str) -> str:
		return self.add_child_row(
			"Raven Document Notification",
			"Merge Notification",
			"recipients",
			"Raven Document Notification Recipients",
			channel_type="Channel",
			variable_type=variable_type,
			value=channel,
		)

	def add_child_row(
		self, parenttype: str, parent: str, parentfield: str, doctype: str, **values: str
	) -> str:
		row = frappe.get_doc(
			{
				"doctype": doctype,
				"parenttype": parenttype,
				"parent": parent,
				"parentfield": parentfield,
				**values,
			}
		)
		row.db_insert()
		return row.name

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
		self.make_channel_admin(shared_channel.name, self.old_user)

		old_dm_with_third = self.direct_message(self.old_user, self.third_user)
		new_dm_with_third = self.direct_message(self.new_user, self.third_user)
		dm_between_them = self.direct_message(self.old_user, self.new_user)

		channel_message = self.post(self.old_user, shared_channel.name, "from the old account")
		old_dm_message = self.post(self.old_user, old_dm_with_third, "old to third")
		new_dm_message = self.post(self.new_user, new_dm_with_third, "new to third")
		note_to_self = self.post(self.old_user, dm_between_them, "old to new")
		self.react_as(self.old_user, channel_message)
		self.react_as(self.new_user, channel_message)
		self.react_as(self.old_user, old_dm_message)
		self.react_with_custom_emoji_as(self.old_user, channel_message, "Fête")
		self.react_with_custom_emoji_as(self.new_user, channel_message, "fete")
		self.mention_and_save_as([self.old_user.title(), self.new_user], channel_message)
		self.store_users_in_reverse_order_and_title_case(old_dm_with_third)
		self.store_users_in_reverse_order_and_title_case(new_dm_with_third)
		self.make_channel_admin(old_dm_with_third, self.old_user)
		self.make_channel_admin(old_dm_with_third, self.third_user)
		self.group_and_pin_for_third_user(old_dm_with_third)
		static_recipient = self.add_channel_recipient(old_dm_with_third, "Static")
		self.add_channel_recipient(new_dm_with_third, "DocField")

		typed_target = f" {self.new_user.title()} "
		self.rename_user(typed_target, merge=True)
		self.assertFalse(frappe.db.exists("Raven Message Reaction", {"owner": self.old_user}))
		rewrite_owner_fields(self.old_user, self.new_user)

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
		self.assertEqual(
			frappe.db.count("Raven Channel Member", {"channel_id": new_dm_with_third, "is_admin": 1}), 2
		)
		first_user, second_user = sorted([self.new_user, self.third_user], reverse=True)
		self.assertEqual(
			frappe.db.get_value(
				"Raven Channel", new_dm_with_third, ["dm_user_1", "dm_user_2", "channel_name"]
			),
			(first_user, second_user, f"{first_user} _ {second_user}"),
		)
		for settings in ("Raven Grouped Channels", "Raven Pinned Channels"):
			self.assertEqual(
				frappe.get_all(settings, {"parent": self.third_user}, pluck="channel_id"),
				[new_dm_with_third],
			)
		self.assertEqual(
			frappe.db.get_value("Raven Document Notification Recipients", static_recipient, "value"),
			new_dm_with_third,
		)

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
		self.assertEqual(reactions["fete"]["users"], [self.new_user])
		self.assertNotIn("Fête", reactions)
		self.assertEqual(
			frappe.get_all("Raven Mention", {"parent": channel_message}, pluck="user"), [self.new_user]
		)
		self.assertEqual(
			json.loads(frappe.db.get_value("Raven Message", channel_message, "_liked_by")),
			[self.new_user],
		)

	def test_merging_a_user_without_raven_leaves_messages_alone(self):
		frappe.delete_doc("Raven User", self.old_user, ignore_permissions=True)
		with patch("frappe.enqueue") as enqueue:
			frappe.rename_doc("User", self.old_user, self.new_user, merge=True, force=True)
		enqueued = [call.args[0] for call in enqueue.call_args_list if call.args]
		self.assertNotIn(rewrite_user_id_in_messages, enqueued)

	def test_merging_into_a_bot_keeps_the_raven_user(self):
		frappe.db.set_value("Raven User", self.new_user, {"type": "Bot", "user": None})
		merge_raven_users(None, old=self.old_user, new=self.new_user, merge=True)
		self.assertTrue(frappe.db.exists("Raven User", self.old_user))

	def test_plain_rename_keeps_every_mention_and_save(self):
		renamed_user = f"renamed-{self.old_user}"
		message = self.post(self.old_user, self.direct_message(self.old_user, self.third_user), "hello")
		self.mention_and_save_as([self.old_user, renamed_user], message)
		self.rename_user(renamed_user, merge=False)
		self.assertEqual(
			frappe.get_all("Raven Mention", {"parent": message}, pluck="user"), [renamed_user] * 2
		)
		self.assertEqual(
			json.loads(frappe.db.get_value("Raven Message", message, "_liked_by")), [renamed_user] * 2
		)

	def test_messages_follow_a_rename_that_only_changed_case(self):
		message = self.post(self.old_user, self.direct_message(self.old_user, self.third_user), "hello")
		self.mention_and_save_as([self.old_user.title()], message)
		rewrite_user_id_in_messages(self.old_user.title(), self.old_user)
		self.assertEqual(
			frappe.get_all("Raven Mention", {"parent": message}, pluck="user"), [self.old_user]
		)

	def test_messages_follow_a_merge_committed_before_the_old_user_is_deleted(self):
		message = self.post(self.old_user, self.direct_message(self.old_user, self.third_user), "hello")
		self.mention_and_save_as([self.old_user], message)
		merge_raven_users(None, old=self.old_user, new=self.new_user, merge=True)
		rewrite_user_id_in_messages(self.old_user, self.new_user, drop_duplicates=True)
		self.assertTrue(frappe.db.exists("User", self.old_user))
		self.assertEqual(
			frappe.get_all("Raven Mention", {"parent": message}, pluck="user"), [self.new_user]
		)

	def test_messages_are_left_alone_when_the_rename_was_rolled_back(self):
		message = self.post(self.old_user, self.direct_message(self.old_user, self.third_user), "hello")
		both_users = [self.old_user, self.new_user]
		self.mention_and_save_as(both_users, message)
		rewrite_user_id_in_messages(self.old_user, self.new_user, drop_duplicates=True)
		self.assertCountEqual(
			frappe.get_all("Raven Mention", {"parent": message}, pluck="user"), both_users
		)
		self.assertEqual(
			json.loads(frappe.db.get_value("Raven Message", message, "_liked_by")), both_users
		)

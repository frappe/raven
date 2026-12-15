from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from raven.api.notifications import get_notifications, get_unread_notification_message_ids
from raven.api.reactions import notify_message_owner

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]


class TestReactionsToBotMessages(IntegrationTestCase):
	"""A bot message is owned by the user the bot posts as. Reactions to it do not notify that user."""

	def setUp(self):
		# Inserting a message would write it into the site's search index; a rollback can't undo that.
		self.no_indexing = patch("frappe.search.sqlite_search.update_doc_index")
		self.no_indexing.start()

		frappe.get_doc("User", "test@example.com").add_roles("Raven Admin", "Raven User")
		frappe.get_doc("User", "test1@example.com").add_roles("Raven User")
		frappe.set_user("test@example.com")
		workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Reactions Workspace", "type": "Public"}
		).insert()
		self.channel = (
			frappe.get_doc(
				{
					"doctype": "Raven Channel",
					"channel_name": "reactions",
					"type": "Public",
					"workspace": workspace.name,
				}
			)
			.insert()
			.name
		)
		self.own_message = self.send_message()
		self.bot_message = self.send_message()
		frappe.db.set_value("Raven Message", self.bot_message, "is_bot_message", 1)

		# test1 reacts to both.
		frappe.set_user("test1@example.com")
		for message in (self.own_message, self.bot_message):
			frappe.get_doc(
				{
					"doctype": "Raven Message Reaction",
					"message": message,
					"channel_id": self.channel,
					"reaction": "👍",
				}
			).db_insert()

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		self.no_indexing.stop()

	def send_message(self) -> str:
		message = {"doctype": "Raven Message", "channel_id": self.channel, "text": "hello"}
		return frappe.get_doc(message).insert().name

	def test_owner_is_not_told_live(self):
		with patch("frappe.publish_realtime") as publish:
			notify_message_owner(self.bot_message)
			publish.assert_not_called()

			notify_message_owner(self.own_message)
			self.assertEqual(publish.call_args.kwargs["user"], "test@example.com")

	def test_owner_does_not_see_them_in_notifications(self):
		frappe.set_user("test@example.com")
		listed = [row["message_id"] for row in get_notifications("reaction")]
		self.assertEqual(listed, [self.own_message])
		self.assertEqual(get_unread_notification_message_ids(), [self.own_message])

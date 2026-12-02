from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from raven.api.notifications import get_notifications
from raven.api.preview_links import get_preview_link, hide_link_preview
from raven.links import normalize_url

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]

SECRET_URL = "https://example.com/invite?token=posted-in-a-private-dm"


class TestLinkPreviewPermissions(IntegrationTestCase):
	def setUp(self):
		# test1 is a Raven User, test2 is not
		frappe.get_doc("User", "test1@example.com").add_roles("Raven User")
		frappe.get_doc("User", "test2@example.com").remove_roles("Raven User")
		frappe.get_doc(
			{
				"doctype": "Raven Link Preview",
				"url": normalize_url(SECRET_URL),
				"title": "Private invite",
				"status": "Fetched",
			}
		).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")

	def test_get_preview_link_needs_the_raven_user_role(self):
		frappe.set_user("test2@example.com")
		with self.assertRaises(frappe.PermissionError):
			get_preview_link([SECRET_URL])

		# The old mobile app still reads previews this way.
		frappe.set_user("test1@example.com")
		self.assertEqual(get_preview_link([SECRET_URL])[0]["title"], "Private invite")


class TestHideLinkPreview(IntegrationTestCase):
	def setUp(self):
		# Inserting a message would write it into the site's search index; a rollback can't undo that.
		self.no_indexing = patch("frappe.search.sqlite_search.update_doc_index")
		self.no_indexing.start()

		# test1 can read the channel (workspace member) but didn't send the message.
		frappe.get_doc("User", "test@example.com").add_roles("Raven Admin", "Raven User")
		frappe.get_doc("User", "test1@example.com").add_roles("Raven User")
		frappe.set_user("test@example.com")
		workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Preview Workspace", "type": "Public"}
		).insert()
		frappe.get_doc(
			{"doctype": "Raven Workspace Member", "user": "test1@example.com", "workspace": workspace.name}
		).insert(ignore_permissions=True)
		self.channel = (
			frappe.get_doc(
				{
					"doctype": "Raven Channel",
					"channel_name": "previews",
					"type": "Public",
					"workspace": workspace.name,
				}
			)
			.insert()
			.name
		)
		self.message = frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": self.channel,
				"message_type": "Text",
				"text": "see https://example.com/page",
			}
		).insert()

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		self.no_indexing.stop()

	def test_only_the_sender_can_remove_a_preview(self):
		# It hides the preview for everyone, so a reader must not do it to someone else's message.
		frappe.set_user("test1@example.com")
		with self.assertRaises(frappe.PermissionError):
			hide_link_preview(self.message.name)
		self.assertEqual(frappe.db.get_value("Raven Message", self.message.name, "hide_link_preview"), 0)

	def test_sender_removes_the_preview(self):
		hide_link_preview(self.message.name)
		self.assertEqual(frappe.db.get_value("Raven Message", self.message.name, "hide_link_preview"), 1)

	def test_a_sender_who_left_the_channel_cannot_remove_it(self):
		# Same rule as editing: only while still a member.
		frappe.db.delete(
			"Raven Channel Member", {"channel_id": self.channel, "user_id": "test@example.com"}
		)
		frappe.cache().delete_value(f"raven:channel_members:{self.channel}")
		with self.assertRaises(frappe.PermissionError):
			hide_link_preview(self.message.name)

	def test_sender_brings_the_preview_back(self):
		hide_link_preview(self.message.name)
		hide_link_preview(self.message.name, hide=False)
		self.assertEqual(frappe.db.get_value("Raven Message", self.message.name, "hide_link_preview"), 0)

	def test_notifications_carry_the_removed_preview(self):
		# Notification rows render the message's links; without the flag they keep hover cards.
		hide_link_preview(self.message.name)
		frappe.get_doc(
			{
				"doctype": "Raven Mention",
				"parent": self.message.name,
				"parenttype": "Raven Message",
				"parentfield": "mentions",
				"user": "test1@example.com",
			}
		).db_insert()
		frappe.set_user("test1@example.com")
		frappe.get_doc(
			{
				"doctype": "Raven Message Reaction",
				"message": self.message.name,
				"channel_id": self.channel,
				"reaction": "👍",
			}
		).db_insert()
		self.assertEqual(get_notifications("mention")[0]["hide_link_preview"], 1)

		frappe.set_user("test@example.com")
		self.assertEqual(get_notifications("reaction")[0]["hide_link_preview"], 1)

import frappe
from frappe.tests import IntegrationTestCase

from raven.api.raven_message import get_all_files_shared_in_channel
from raven.api.search import get_channel_files

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]


class TestChannelFiles(IntegrationTestCase):
	def setUp(self):
		# test1 joins the workspace, test3 does not. Both are Raven Users.
		frappe.get_doc("User", "test@example.com").add_roles("Raven Admin", "Raven User")
		frappe.get_doc("User", "test1@example.com").add_roles("Raven User")
		frappe.get_doc("User", "test3@example.com").add_roles("Raven User")

		frappe.set_user("test@example.com")
		workspace = self.workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Files Workspace", "type": "Public"}
		).insert()
		frappe.get_doc(
			{"doctype": "Raven Workspace Member", "user": "test1@example.com", "workspace": workspace.name}
		).insert(ignore_permissions=True)
		self.channels = {
			channel_type: frappe.get_doc(
				{
					"doctype": "Raven Channel",
					"channel_name": f"files-{channel_type.lower()}",
					"type": channel_type,
					"workspace": workspace.name,
				}
			)
			.insert()
			.name
			for channel_type in ("Public", "Open")
		}
		frappe.clear_cache()

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		frappe.clear_cache()

	def test_workspace_member_can_list_files(self):
		frappe.set_user("test1@example.com")
		for channel in self.channels.values():
			self.assertEqual(get_all_files_shared_in_channel(channel), [])

	def test_outsider_cannot_list_files(self):
		# The audit's case: a user outside the workspace read Public/Open channel files.
		frappe.set_user("test3@example.com")
		for channel in self.channels.values():
			with self.assertRaises(frappe.PermissionError):
				get_all_files_shared_in_channel(channel)
			with self.assertRaises(frappe.PermissionError):
				get_channel_files(channel)

	def test_non_member_cannot_list_private_channel_files(self):
		private = (
			frappe.get_doc(
				{
					"doctype": "Raven Channel",
					"channel_name": "files-private",
					"type": "Private",
					"workspace": self.workspace.name,
				}
			)
			.insert()
			.name
		)
		frappe.set_user("test1@example.com")
		with self.assertRaises(frappe.PermissionError):
			get_channel_files(private)


class TestChannelFilesOwner(IntegrationTestCase):
	def setUp(self):
		frappe.get_doc("User", "test@example.com").add_roles("Raven Admin", "Raven User")
		frappe.set_user("test@example.com")
		workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Files Owner Workspace", "type": "Public"}
		).insert()
		self.channel = (
			frappe.get_doc(
				{
					"doctype": "Raven Channel",
					"channel_name": "files-owner",
					"type": "Public",
					"workspace": workspace.name,
				}
			)
			.insert()
			.name
		)
		# db_insert skips hooks, so nothing reaches the site's search index.
		# The last is a bot's message, stored under whoever triggered the bot.
		senders = [("test@example.com", 0), ("test1@example.com", 0), ("test1@example.com", 1)]
		for index, (owner, is_bot) in enumerate(senders):
			name = f"files-owner-{index}"
			frappe.get_doc(
				{
					"doctype": "Raven Message",
					"name": name,
					"channel_id": self.channel,
					"message_type": "File",
					"file": f"/files/{index}.png",
					"is_bot_message": is_bot,
				}
			).db_insert()
			# db_insert stamps the session user as owner.
			frappe.db.set_value("Raven Message", name, "owner", owner, update_modified=False)

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")

	def test_filters_by_sender_leaving_out_bot_messages(self):
		rows = get_channel_files(self.channel, owner="test1@example.com")
		self.assertEqual([row["id"] for row in rows], ["files-owner-1"])

	def test_filters_by_file_extension(self):
		frappe.db.set_value(
			"Raven Message", "files-owner-0", "file", "/private/files/report.PDF?fid=abc"
		)
		frappe.db.set_value("Raven Message", "files-owner-1", "file", "/files/notes.pdf.txt")

		rows = get_channel_files(self.channel, file_type='["pdf"]')
		self.assertEqual([row["id"] for row in rows], ["files-owner-0"])
		rows = get_channel_files(self.channel, file_type=["pdf", "png"])
		self.assertEqual({row["id"] for row in rows}, {"files-owner-0", "files-owner-2"})

	def test_file_extension_cannot_be_a_wildcard(self):
		with self.assertRaises(frappe.ValidationError):
			get_channel_files(self.channel, file_type=["%"])

	def test_no_owner_lists_everyone(self):
		self.assertEqual(len(get_channel_files(self.channel)), 3)

	def test_page_size_is_clamped(self):
		self.assertEqual(len(get_channel_files(self.channel, limit=0)), 1)

	def test_cursor_needs_both_parts(self):
		with self.assertRaises(frappe.ValidationError):
			get_channel_files(self.channel, cursor_creation="2026-01-01 10:00:00.000000")

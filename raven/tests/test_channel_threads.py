from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from raven.api.threads import get_channel_threads

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]


class TestChannelThreads(IntegrationTestCase):
	def setUp(self):
		# Inserting messages would write them into the site's search index; a rollback can't undo that.
		self.no_indexing = patch("frappe.search.sqlite_search.update_doc_index")
		self.no_indexing.start()

		frappe.get_doc("User", "test@example.com").add_roles("Raven Admin", "Raven User")
		frappe.get_doc("User", "test3@example.com").add_roles("Raven User")
		frappe.set_user("test@example.com")
		workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Threads Workspace", "type": "Public"}
		).insert()
		self.channel = self._channel("threads-main", workspace.name)
		self.other_channel = self._channel("threads-other", workspace.name)

		# t1 is the oldest thread root; "plain" never became a thread.
		self.roots = [
			self._message(self.channel, f"t{i}", f"2026-01-0{i} 10:00:00.000000", is_thread=1)
			for i in (1, 2, 3)
		]
		self._message(self.channel, "plain", "2026-01-04 10:00:00.000000")
		self.other_root = self._message(
			self.other_channel, "elsewhere", "2026-01-05 10:00:00.000000", is_thread=1
		)
		frappe.clear_cache()

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		self.no_indexing.stop()
		frappe.clear_cache()

	def _channel(self, name, workspace, channel_type="Public"):
		return (
			frappe.get_doc(
				{
					"doctype": "Raven Channel",
					"channel_name": name,
					"type": channel_type,
					"workspace": workspace,
				}
			)
			.insert()
			.name
		)

	def _message(self, channel, text, creation, is_thread=0):
		name = (
			frappe.get_doc(
				{"doctype": "Raven Message", "channel_id": channel, "message_type": "Text", "text": text}
			)
			.insert()
			.name
		)
		frappe.db.set_value(
			"Raven Message", name, {"creation": creation, "is_thread": is_thread}, update_modified=False
		)
		return name

	def test_lists_thread_roots_newest_first(self):
		rows = get_channel_threads(self.channel)
		self.assertEqual([row["name"] for row in rows], self.roots[::-1])
		self.assertEqual(rows[0]["author"], "test@example.com")

	def test_cursor_pages_cover_every_thread_once(self):
		names, cursor = [], {}
		while True:
			page = get_channel_threads(self.channel, limit=1, **cursor)
			names += [row["name"] for row in page]
			if len(page) < 1:
				break
			# Over HTTP the client gets creation as a string, and sends that string back.
			cursor = {"cursor_creation": str(page[-1]["creation"]), "cursor_id": page[-1]["name"]}
		self.assertEqual(names, self.roots[::-1])

	def test_filters_by_root_author_leaving_out_bot_messages(self):
		# A bot's message is stored under whoever triggered the bot.
		for root, is_bot in ((self.roots[0], 0), (self.roots[1], 1)):
			frappe.db.set_value(
				"Raven Message",
				root,
				{"owner": "test3@example.com", "is_bot_message": is_bot},
				update_modified=False,
			)
		names = [row["name"] for row in get_channel_threads(self.channel, owner="test3@example.com")]
		self.assertEqual(names, [self.roots[0]])

	def test_other_channel_threads_excluded(self):
		names = [row["name"] for row in get_channel_threads(self.channel, limit=100)]
		self.assertNotIn(self.other_root, names)

	def test_denied_without_channel_access(self):
		workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Private Threads", "type": "Private"}
		).insert()
		private = self._channel("threads-private", workspace.name, channel_type="Private")
		frappe.set_user("test3@example.com")
		with self.assertRaises(frappe.PermissionError):
			get_channel_threads(private)

	def test_a_half_cursor_is_rejected(self):
		with self.assertRaises(frappe.ValidationError):
			get_channel_threads(self.channel, cursor_creation="2026-01-02 10:00:00.000000")

	def test_denied_outside_the_workspace(self):
		# A Public channel is open to its workspace, not the whole site.
		frappe.set_user("test3@example.com")
		with self.assertRaises(frappe.PermissionError):
			get_channel_threads(self.channel)

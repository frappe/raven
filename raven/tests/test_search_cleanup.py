import sqlite3
from unittest.mock import MagicMock, patch

import frappe
from frappe.tests import IntegrationTestCase

from raven.patches.v3_0 import remove_deleted_messages_from_search
from raven.tests.test_search_order import OrderTestSearch, _doc, _drop_index, _names

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]


class TestIndexCleanup(IntegrationTestCase):
	def setUp(self):
		frappe.get_doc("User", "test@example.com").add_roles("Raven Admin", "Raven User")
		frappe.set_user("test@example.com")
		workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Search Delete Workspace", "type": "Public"}
		).insert()
		self.channel = (
			frappe.get_doc(
				{
					"doctype": "Raven Channel",
					"channel_name": "search-delete",
					"type": "Public",
					"workspace": workspace.name,
				}
			)
			.insert()
			.name
		)
		OrderTestSearch.allowed = [self.channel, "ch-a"]
		self.search = OrderTestSearch()
		_drop_index(self.search)
		self.search._ensure_fts_table()
		self.search._index_documents(
			[
				_doc("gone", "deploy notes", "2026-01-01 10:00:00.000000", channel=self.channel),
				_doc("kept", "deploy notes", "2026-01-02 10:00:00.000000"),
			]
		)

	def tearDown(self):
		_drop_index(self.search)
		frappe.db.rollback()
		frappe.set_user("Administrator")

	def test_deleting_a_channel_removes_its_messages_from_search(self):
		# Deleting a thread's root message deletes its thread channel the same way.
		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			frappe.delete_doc("Raven Channel", self.channel)
			self.assertIn("gone", _names(self.search.get_page("deploy")))
			frappe.db.after_commit.run()  # what a commit does
		self.assertEqual(_names(self.search.get_page("deploy")), ["kept"])

	def test_a_failed_channel_delete_keeps_its_messages_searchable(self):
		# Frappe checks links after on_trash; a webhook still pointing here fails the delete.
		frappe.get_doc(
			{"doctype": "Raven Incoming Webhook", "channel_id": self.channel, "bot": "any-bot"}
		).db_insert()
		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			with self.assertRaises(frappe.LinkExistsError):
				frappe.delete_doc("Raven Channel", self.channel)
			frappe.db.rollback()  # what the failed request does
			frappe.db.after_commit.run()
		self.assertIn("gone", _names(self.search.get_page("deploy")))

	def test_cleanup_removes_rows_of_messages_that_no_longer_exist(self):
		# Indexed into the test index, never the site's own.
		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			real = frappe.get_doc(
				{
					"doctype": "Raven Message",
					"channel_id": self.channel,
					"message_type": "Text",
					"text": "<p>deploy live</p>",
				}
			).insert()
		self.search.index_doc("Raven Message", real.name)

		# batch_size=1 walks every batch boundary.
		removed = self.search.remove_missing_messages(batch_size=1)

		self.assertEqual(removed, 2)
		self.assertEqual(_names(self.search.get_page("deploy")), [real.name])

	def test_a_savepoint_rollback_keeps_the_channel_searchable(self):
		# Bots without write access run functions inside a savepoint and roll it back.
		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			frappe.db.savepoint("before_delete")
			frappe.delete_doc("Raven Channel", self.channel)
			frappe.db.rollback(save_point="before_delete")
			frappe.db.after_commit.run()
		self.assertIn("gone", _names(self.search.get_page("deploy")))

	def test_deleting_a_thread_unflags_its_root_in_search(self):
		from raven.api.threads import create_thread

		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			root = frappe.get_doc(
				{
					"doctype": "Raven Message",
					"channel_id": self.channel,
					"message_type": "Text",
					"text": "deploy plan",
				}
			).insert()
			create_thread(root.name)
			self.assertIn(root.name, _names(self.search.get_page("deploy", {"is_thread": 1})))

			# "Delete thread" deletes the thread channel; the root message stays.
			frappe.delete_doc("Raven Channel", root.name)
			frappe.db.after_commit.run()
		self.assertNotIn(root.name, _names(self.search.get_page("deploy", {"is_thread": 1})))

	def test_an_index_error_does_not_block_deleting_a_channel(self):
		locked = sqlite3.OperationalError("database is locked")
		with patch("raven.api.search.RavenSearch", OrderTestSearch), patch.object(
			OrderTestSearch, "remove_channel", side_effect=locked
		):
			frappe.delete_doc("Raven Channel", self.channel)
			frappe.db.after_commit.run()
		self.assertFalse(frappe.db.exists("Raven Channel", self.channel))

	def test_reindexing_a_message_keeps_one_row(self):
		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			message = frappe.get_doc(
				{
					"doctype": "Raven Message",
					"channel_id": self.channel,
					"message_type": "Text",
					"text": "deploy twice",
				}
			).insert()
			self.search.index_doc("Raven Message", message.name)
			self.search.index_doc("Raven Message", message.name)
		self.assertEqual(_names(self.search.get_page("twice")), [message.name])

	def test_reindexing_a_message_that_no_longer_indexes_removes_it(self):
		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			message = frappe.get_doc(
				{
					"doctype": "Raven Message",
					"channel_id": self.channel,
					"message_type": "Text",
					"text": "deploy gone",
				}
			).insert()
			# prepare_document returns None when, say, the message's channel can't be resolved.
			with patch.object(OrderTestSearch, "prepare_document", return_value=None):
				self.search.index_doc("Raven Message", message.name)
		self.assertEqual(_names(self.search.get_page("gone")), [])


class TestCleanupPatch(IntegrationTestCase):
	def test_an_index_error_does_not_block_migrate(self):
		search = MagicMock()
		search.return_value.remove_missing_messages.side_effect = sqlite3.OperationalError(
			"disk I/O error"
		)
		with patch.object(remove_deleted_messages_from_search, "RavenSearch", search):
			remove_deleted_messages_from_search.execute()

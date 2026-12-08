import sqlite3
from unittest.mock import MagicMock, patch

import frappe
from frappe.search.sqlite_search import SQLiteSearch
from frappe.tests import IntegrationTestCase

from raven.patches.v3_0 import remove_deleted_messages_from_search
from raven.tests.test_search_order import OrderTestSearch, _doc, _drop_index, _names

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]


def _insert_only(search, documents):
	"""Frappe v15's _index_documents: it inserts without deleting the document's old row first."""
	fields = ["doc_id", *search.schema["text_fields"], *search.schema["metadata_fields"]]
	rows = [
		tuple(doc["id"] if field == "doc_id" else doc.get(field, "") for field in fields)
		for doc in documents
	]
	sql = f"INSERT INTO search_fts ({', '.join(fields)}) VALUES ({', '.join('?' for _ in fields)})"
	for row in rows:
		search.sql(sql, row, commit=True)


class TestIndexCleanup(IntegrationTestCase):
	def setUp(self):
		# These cover indexing on save, which Raven keeps where Frappe can't size its queue.
		immediate = patch("raven.api.search.INDEX_QUEUE", False)
		immediate.start()
		self.addCleanup(immediate.stop)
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

	def _message(self, text):
		# Saving indexes the message, so point that at the test index, never the site's own.
		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			return frappe.get_doc(
				{"doctype": "Raven Message", "channel_id": self.channel, "message_type": "Text", "text": text}
			).insert()

	def test_deleting_a_channel_removes_its_messages_from_search(self):
		# A thread reply's channel_id is its thread; the channel is its parent_channel_id.
		reply = _doc("reply", "deploy notes", "2026-01-03 10:00:00.000000", channel=self.channel)
		self.search._index_documents([{**reply, "channel_id": "thread-root"}])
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
		real = self._message("<p>deploy live</p>")
		self.search.index_doc("Raven Message", real.name)

		# batch_size=1 walks every batch boundary.
		removed = self.search.remove_missing_messages(batch_size=1)

		self.assertEqual(removed, 2)
		self.assertEqual(_names(self.search.get_page("deploy")), [real.name])

	def test_cleanup_removes_rows_of_deleted_channels(self):
		# A deleted channel's thread replies outlive it in MariaDB, so their messages still exist.
		real = self._message("<p>deploy live</p>")
		orphan = self._message("<p>deploy orphan</p>")
		self.search.index_doc("Raven Message", real.name)
		self.search._index_documents(
			[_doc(orphan.name, "deploy orphan", "2026-01-03 10:00:00.000000", channel="deleted-channel")]
		)

		self.search.remove_missing_messages()

		rows = self.search.sql("SELECT doc_id FROM search_fts", read_only=True)
		self.assertEqual([row["doc_id"] for row in rows], [f"Raven Message:{real.name}"])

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
			root = self._message("deploy plan")
			create_thread(root.name)
			self.assertIn(root.name, _names(self.search.get_page("deploy", {"is_thread": 1})))

			# "Delete thread" deletes the thread channel; the root message stays.
			frappe.delete_doc("Raven Channel", root.name)
			frappe.db.after_commit.run()
		self.assertNotIn(root.name, _names(self.search.get_page("deploy", {"is_thread": 1})))

	def test_deleting_a_thread_unflags_its_root_at_once_with_the_queue(self):
		# Queued, the root would stay a thread in search until the next run, leading to no thread.
		if not hasattr(SQLiteSearch, "add_to_queue"):
			self.skipTest("This Frappe indexes on save; it has no index queue.")
		from frappe.search.sqlite_search import index_docs_in_queue

		from raven.api.threads import create_thread

		with (
			patch("raven.api.search.INDEX_QUEUE", True),
			patch("raven.api.search.RavenSearch", OrderTestSearch),
			patch("frappe.search.sqlite_search.get_search_classes", return_value=[OrderTestSearch]),
		):
			root = self._message("deploy plan")
			create_thread(root.name)
			index_docs_in_queue()
			self.assertIn(root.name, _names(self.search.get_page("deploy", {"is_thread": 1})))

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

	def test_a_saved_message_is_searchable_once_the_queue_runs(self):
		if not hasattr(SQLiteSearch, "add_to_queue"):
			self.skipTest("This Frappe indexes on save; it has no index queue.")
		from frappe.search.sqlite_search import index_docs_in_queue

		with patch("raven.api.search.INDEX_QUEUE", True):
			message = self._message("deploy queued")
			self.assertEqual(_names(self.search.get_page("queued")), [])
			with patch("frappe.search.sqlite_search.get_search_classes", return_value=[OrderTestSearch]):
				index_docs_in_queue()
		self.assertEqual(_names(self.search.get_page("queued")), [message.name])

	def test_an_edit_is_searchable_at_once_and_queued_again(self):
		# Queued alone, text the sender removed would stay searchable until the next run. Queued
		# again too, so a run that read the message before the edit can't leave its old text.
		if not hasattr(SQLiteSearch, "add_to_queue"):
			self.skipTest("This Frappe indexes on save; it has no index queue.")
		from frappe.search.sqlite_search import index_docs_in_queue

		with patch("raven.api.search.INDEX_QUEUE", True):
			message = self._message("deploy secret")
			with patch("frappe.search.sqlite_search.get_search_classes", return_value=[OrderTestSearch]):
				index_docs_in_queue()
			with patch("raven.api.search.RavenSearch", OrderTestSearch):
				message.text = "<p>deploy redacted</p>"
				message.save()
		self.assertEqual(_names(self.search.get_page("secret")), [])
		self.assertEqual(_names(self.search.get_page("redacted")), [message.name])
		queued = self.search.sql("SELECT doc_id FROM search_index_queue", read_only=True)
		self.assertEqual([row["doc_id"] for row in queued], [f"Raven Message:{message.name}"])

	def test_reindexing_a_message_keeps_one_row(self):
		message = self._message("deploy twice")
		self.search.index_doc("Raven Message", message.name)
		self.search.index_doc("Raven Message", message.name)
		self.assertEqual(_names(self.search.get_page("twice")), [message.name])

	def test_reindexing_deletes_once_when_frappe_replaces_rows(self):
		# Each delete by doc_id scans the whole index, and Frappe v16+ deletes before inserting.
		message = self._message("deploy once")
		with patch("raven.api.search.INDEX_REPLACES_ROWS", True), patch.object(
			OrderTestSearch, "remove_doc"
		) as remove_doc:
			self.search.index_doc("Raven Message", message.name)
		remove_doc.assert_not_called()

	def test_reindexing_keeps_one_row_on_frappe_v15(self):
		# A v15 index has no row map; with one, rows inserted below would go untracked.
		self.search.sql("DROP TABLE IF EXISTS search_fts_rows", commit=True)
		message = self._message("deploy v15")
		with patch("raven.api.search.INDEX_REPLACES_ROWS", False), patch.object(
			OrderTestSearch, "_index_documents", _insert_only
		):
			self.search.index_doc("Raven Message", message.name)
			self.search.index_doc("Raven Message", message.name)
		self.assertEqual(_names(self.search.get_page("v15")), [message.name])

	def test_reindexing_a_message_that_no_longer_indexes_removes_it(self):
		message = self._message("deploy gone")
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

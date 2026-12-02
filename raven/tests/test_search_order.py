import contextlib
import os
import sqlite3
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from raven.api.search import RavenSearch, sqlite_search


class OrderTestSearch(RavenSearch):
	INDEX_NAME = "test_raven_search_order.db"
	allowed = ["ch-a", "ch-b"]

	def get_search_filters(self):
		return {"parent_channel_id": list(self.allowed)}


def _drop_index(search):
	"""drop_index removes only the .db file; SQLite's WAL sidecar files stay behind."""
	search.drop_index()
	for suffix in ("-wal", "-shm"):
		with contextlib.suppress(FileNotFoundError):
			os.remove(search.db_path + suffix)


def _doc(name, content, creation, channel="ch-a"):
	return {
		"doctype": "Raven Message",
		"name": name,
		"title": "",
		"content": content,
		"preview_search_text": "",
		"channel_id": channel,
		"parent_channel_id": channel,
		"creation": creation,
		"message_type": "Text",
	}


def _build_vocabulary(search):
	"""The spelling vocabulary from every indexed row, as a full index build makes it."""
	if hasattr(search, "_build_vocabulary_incremental"):  # Frappe v16+
		search._build_vocabulary_incremental()
	else:
		rows = search.sql("SELECT title, content FROM search_fts", read_only=True)
		search._build_vocabulary([dict(row) for row in rows])


def _names(rows):
	return [row["name"] for row in rows]


def _walk(search, query, filters=None, limit=2):
	"""Every page by cursor until a short page; the concatenated names."""
	names, cursor = [], {}
	while True:
		page = search.get_page(query, filters, limit, **cursor)
		names += _names(page)
		if len(page) < limit:
			return names
		cursor = {"cursor_creation": page[-1]["creation"], "cursor_id": page[-1]["id"]}


class TestSearchOrder(IntegrationTestCase):
	def setUp(self):
		OrderTestSearch.allowed = ["ch-a", "ch-b"]
		self.search = OrderTestSearch()
		_drop_index(self.search)
		self.search._ensure_fts_table()
		# m1 is the strongest word match but the oldest message.
		self.search._index_documents(
			[
				_doc("m1", "deploy deploy deploy", "2026-01-01 10:00:00.000000"),
				*[
					_doc(f"m{i}", f"we deploy on day {i}", f"2026-01-0{i} 10:00:00.000000") for i in range(2, 6)
				],
				_doc("hidden", "deploy the secret", "2026-01-09 10:00:00.000000", channel="ch-c"),
			]
		)

	def tearDown(self):
		_drop_index(self.search)

	def test_text_search_is_newest_first(self):
		rows = self.search.get_page("deploy", limit=10)
		self.assertEqual(_names(rows), ["m5", "m4", "m3", "m2", "m1"])

	def test_bot_filter_needs_a_list_to_leave_out_bots(self):
		# A falsy scalar filter is skipped, so the drawer sends is_bot_message as [0].
		self.search._index_documents(
			[
				{**_doc("human", "standup notes", "2026-02-01 10:00:00.000000"), "is_bot_message": 0},
				{**_doc("bot", "standup reminder", "2026-02-02 10:00:00.000000"), "is_bot_message": 1},
			]
		)
		self.assertEqual(_names(self.search.get_page("standup", {"is_bot_message": [0]})), ["human"])

	def test_cursor_pages_cover_every_match_once(self):
		self.assertEqual(_walk(self.search, "deploy"), ["m5", "m4", "m3", "m2", "m1"])

	def test_same_creation_rows_split_across_pages(self):
		self.search._index_documents(
			[_doc(f"t{i}", "release notes", "2026-02-01 09:00:00.000000") for i in (1, 2, 3)]
		)
		self.assertEqual(_walk(self.search, "release"), ["t3", "t2", "t1"])

	def test_no_query_lists_newest_first_with_cursor(self):
		first = self.search.get_page(None, limit=2)
		self.assertEqual(_names(first), ["m5", "m4"])
		second = self.search.get_page(
			None, limit=2, cursor_creation=first[-1]["creation"], cursor_id=first[-1]["id"]
		)
		self.assertEqual(_names(second), ["m3", "m2"])

	def test_a_blank_query_lists_like_no_query(self):
		self.assertEqual(_names(self.search.get_page("   ", limit=2)), ["m5", "m4"])

	def test_filter_applies_with_cursor(self):
		self.search._index_documents(
			[
				_doc("b1", "deploy from b", "2026-01-06 10:00:00.000000", channel="ch-b"),
				_doc("b2", "deploy from b again", "2026-01-07 10:00:00.000000", channel="ch-b"),
			]
		)
		self.assertEqual(_walk(self.search, "deploy", {"channel_id": "ch-b"}, limit=1), ["b2", "b1"])

	def test_no_accessible_channels_returns_nothing(self):
		OrderTestSearch.allowed = []
		self.assertEqual(self.search.get_page("deploy"), [])
		self.assertEqual(self.search.get_page(None), [])

	def test_caller_cannot_widen_the_permission_filter(self):
		widened = {"parent_channel_id": ["ch-c"], "channel_id": "ch-c"}
		for query in ("deploy", None):
			with self.subTest(query=query):
				self.assertNotIn("hidden", _names(self.search.get_page(query, widened, limit=100)))

	def test_fts_syntax_only_query_returns_empty(self):
		# Every term is quoted, so FTS syntax in a query is matched as text, never parsed.
		for query in ['"', "*", "-", "("]:
			with self.subTest(query=query):
				self.assertEqual(self.search.get_page(query), [])

	def test_a_nul_character_in_the_query_is_ignored(self):
		self.assertEqual(_names(self.search.get_page("dep\x00loy", limit=2)), ["m5", "m4"])

	def test_an_index_error_reaches_the_caller(self):
		locked = sqlite3.OperationalError("database is locked")
		for query in ("deploy", None):
			with (
				self.subTest(query=query),
				patch.object(self.search, "raise_if_not_indexed"),
				patch.object(self.search, "sql", side_effect=locked),
			):
				with self.assertRaises(sqlite3.OperationalError):
					self.search.get_page(query)

	def test_unknown_filter_keys_are_rejected_before_any_sql(self):
		# Keys become column names in the SQL text; get_page is the boundary, whoever calls it.
		for query in ("deploy", None):
			with self.subTest(query=query), self.assertRaises(frappe.ValidationError):
				self.search.get_page(query, {"1=1 OR channel_id": "x"})

	def test_a_half_cursor_is_rejected(self):
		with self.assertRaises(frappe.ValidationError):
			self.search.get_page("deploy", cursor_creation="2026-01-03 10:00:00.000000")

	def test_rows_carry_the_fields_the_client_reads(self):
		for query in ("deploy", None):
			with self.subTest(query=query):
				row = self.search.get_page(query, limit=1)[0]
				self.assertEqual(row["id"], "Raven Message:m5")
				self.assertEqual(row["name"], "m5")
				self.assertEqual(row["doctype"], "Raven Message")
				self.assertEqual(row["channel_id"], "ch-a")
				self.assertEqual(row["creation"], "2026-01-05 10:00:00.000000")
				self.assertIn("author", row)
				self.assertNotIn("owner", row)

	def test_matches_are_highlighted(self):
		self.assertIn("<mark>", self.search.get_page("deploy")[0]["content"])

	def test_endpoint_passes_cursor_and_clamps_limit(self):
		self.search._index_documents(
			[_doc(f"n{i:03d}", "deploy bulk", f"2026-03-01 10:00:{i % 60:02d}.{i:06d}") for i in range(120)]
		)
		with patch("raven.api.search.RavenSearch", OrderTestSearch):
			self.assertEqual(len(sqlite_search(query="deploy", limit=1000)), 100)
			first = sqlite_search(query="deploy", limit=2)
			second = sqlite_search(
				query="deploy",
				limit=2,
				cursor_creation=first[-1]["creation"],
				cursor_id=first[-1]["id"],
			)
		newest_four = _names(self.search.get_page("deploy", limit=4))
		self.assertEqual(_names(second), newest_four[2:])


class TestSpellingCorrection(IntegrationTestCase):
	def setUp(self):
		OrderTestSearch.allowed = ["ch-a"]
		self.search = OrderTestSearch()
		_drop_index(self.search)
		self.search._ensure_fts_table()
		self.search._index_documents(
			[_doc(f"p{i}", "ask priyanka", f"2026-01-0{i} 10:00:00.000000") for i in range(1, 6)]
		)
		# The vocabulary is built with the index; words from later messages are not in it.
		_build_vocabulary(self.search)
		self.search._index_documents([_doc("new", "ask priya", "2026-01-09 10:00:00.000000")])

	def tearDown(self):
		_drop_index(self.search)

	def test_a_word_that_matches_is_not_corrected(self):
		# Corrected to "priyanka", the search would miss the one message that says "priya".
		self.assertIn("new", _names(self.search.get_page("priya")))

	def test_a_word_that_matches_nothing_is_still_corrected(self):
		self.assertIn("p5", _names(self.search.get_page("priyamka")))

	def test_a_word_in_hidden_channels_only_is_corrected_as_if_absent(self):
		# Otherwise whether a word is corrected tells a user it exists in a channel they can't see.
		self.search._index_documents(
			[_doc(f"g{i}", "ask gaurav", f"2026-02-0{i} 10:00:00.000000") for i in range(1, 6)]
		)
		_build_vocabulary(self.search)
		before = _names(self.search.get_page("gauravi"))
		self.search._index_documents(
			[_doc("secret", "ask gauravi", "2026-02-09 10:00:00.000000", channel="ch-c")]
		)
		# A full index build puts the hidden word into the vocabulary too.
		_build_vocabulary(self.search)
		self.assertTrue(before)
		self.assertEqual(_names(self.search.get_page("gauravi")), before)

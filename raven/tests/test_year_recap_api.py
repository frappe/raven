from datetime import date
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, now_datetime

from raven.api.year_recap import (
	_store,
	_user_stats,
	get_year_recap,
	mark_year_recap_viewed,
	will_have_recap,
)
from raven.tests import test_year_recap_stats as stats
from raven.year_recap import site_stats
from raven.year_recap.user_stats import build_user_stats

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]

PLAIN_USER = "test3@example.com"
YEAR = 2031
DECEMBER_26 = date(YEAR, 12, 26)
FUTURE_JANUARY = date(YEAR + 1, 1, 6)


def _site(qualifies=True, threads=()):
	return {"total_messages": 5000, "qualifies": qualifies, "threads": list(threads)}


class TestYearRecapApi(IntegrationTestCase):
	_channel = stats.TestUserStats._channel
	_message = stats.TestUserStats._message
	_thread = stats.TestSiteStats._thread

	def setUp(self):
		stats.TestUserStats.setUp(self)
		frappe.cache.delete_value(site_stats.cache_key(YEAR))
		frappe.set_user("test@example.com")
		self.today = patch("raven.api.year_recap.recap_today", return_value=DECEMBER_26)
		self.today.start()

	def tearDown(self):
		self.today.stop()
		frappe.cache.delete_value(site_stats.cache_key(YEAR))
		stats.TestUserStats.tearDown(self)

	def _site_returns(self, **kwargs):
		return patch("raven.api.year_recap.get_site_stats", return_value=_site(**kwargs))

	def _rows(self, user="test@example.com"):
		return frappe.get_all("Raven Year Recap", {"year": YEAR, "user": user})

	def test_api_outside_window(self):
		with patch("raven.api.year_recap.recap_today", return_value=FUTURE_JANUARY):
			self.assertEqual(get_year_recap(), {"available": False})
		with patch("raven.api.year_recap.recap_today", return_value=date(YEAR + 1, 1, 5)):
			with self._site_returns():
				self.assertTrue(get_year_recap()["available"])

	def test_api_cold_cache_is_pending(self):
		with patch("frappe.enqueue"):
			self.assertEqual(get_year_recap(), {"available": True, "pending": True, "year": YEAR})

	def test_api_quiet_site_skips_user_stats(self):
		with self._site_returns(qualifies=False):
			result = get_year_recap()
		self.assertTrue(result["available"])
		self.assertFalse(result["qualifies"])
		self.assertNotIn("people", result)
		self.assertEqual(self._rows(), [])

	def test_api_reuses_fresh_row(self):
		with self._site_returns():
			get_year_recap()
			with patch("raven.api.year_recap.build_user_stats", wraps=build_user_stats) as build:
				result = get_year_recap()
		build.assert_not_called()
		self.assertEqual(len(self._rows()), 1)
		self.assertIn("people", result)

	def test_api_refreshes_stale_row(self):
		with self._site_returns():
			get_year_recap()
			frappe.db.set_value(
				"Raven Year Recap", self._rows()[0].name, "computed_on", add_days(now_datetime(), -2)
			)
			with patch("raven.api.year_recap.build_user_stats", wraps=build_user_stats) as build:
				get_year_recap()
		build.assert_called_once()

	def test_api_threads_filtered_to_member_workspaces(self):
		frappe.set_user("Administrator")
		root = self._thread(self.channel)
		frappe.set_user("test@example.com")
		thread = {
			"thread": root,
			"title": "t",
			"channel_name": "c",
			"workspace": self.workspace.name,
			"replies": 2,
			"participants": [],
		}
		with self._site_returns(threads=[thread]):
			self.assertEqual(get_year_recap()["threads"], [])
			frappe.get_doc(
				{
					"doctype": "Raven Workspace Member",
					"workspace": self.workspace.name,
					"user": "test@example.com",
				}
			).insert(ignore_if_duplicate=True)
			self.assertEqual([row["thread"] for row in get_year_recap()["threads"]], [root])

	def _cached_thread(self):
		frappe.set_user("Administrator")
		root = self._thread(self.channel)
		frappe.get_doc(
			{
				"doctype": "Raven Workspace Member",
				"workspace": self.workspace.name,
				"user": "test@example.com",
			}
		).insert(ignore_if_duplicate=True)
		threads = site_stats.build_site_stats(YEAR)["threads"]
		frappe.set_user("test@example.com")
		return root, threads

	def _visible(self, threads):
		with self._site_returns(threads=threads):
			return [row["thread"] for row in get_year_recap()["threads"]]

	def test_api_thread_visibility_follows_privacy_changes(self):
		root, threads = self._cached_thread()
		self.assertEqual(self._visible(threads), [root])
		frappe.set_user("Administrator")
		channel = frappe.get_doc("Raven Channel", self.channel)
		channel.type = "Private"
		channel.save()
		frappe.set_user("test@example.com")
		self.assertEqual(self._visible(threads), [])

	def test_api_thread_hidden_when_workspace_becomes_private(self):
		root, threads = self._cached_thread()
		frappe.set_user("Administrator")
		workspace = frappe.get_doc("Raven Workspace", self.workspace.name)
		workspace.type = "Private"
		workspace.save()
		frappe.set_user("test@example.com")
		self.assertEqual(self._visible(threads), [])

	def test_api_thread_hidden_when_channel_moves_to_private_workspace(self):
		root, threads = self._cached_thread()
		frappe.set_user("Administrator")
		private_workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Recap Moved", "type": "Private"}
		).insert()
		channel = frappe.get_doc("Raven Channel", self.channel)
		channel.workspace = private_workspace.name
		channel.save()
		frappe.set_user("test@example.com")
		self.assertEqual(self._visible(threads), [])

	def test_api_thread_hidden_when_root_message_is_deleted(self):
		root, threads = self._cached_thread()
		frappe.db.delete("Raven Message", {"name": root})
		self.assertEqual(self._visible(threads), [])

	def _viewed(self, user="test@example.com"):
		return frappe.db.get_value("Raven Year Recap", {"year": YEAR, "user": user}, "viewed")

	def test_recap_starts_unviewed(self):
		with self._site_returns():
			self.assertIs(get_year_recap()["viewed"], False)

	def test_marking_viewed_sticks(self):
		with self._site_returns():
			get_year_recap()
			mark_year_recap_viewed()
			self.assertIs(get_year_recap()["viewed"], True)
		self.assertEqual(self._viewed(), 1)

	def test_recompute_keeps_viewed(self):
		with self._site_returns():
			get_year_recap()
			mark_year_recap_viewed()
			frappe.db.set_value(
				"Raven Year Recap", self._rows()[0].name, "computed_on", add_days(now_datetime(), -2)
			)
			self.assertIs(get_year_recap()["viewed"], True)

	def test_marking_viewed_touches_only_my_row(self):
		with self._site_returns():
			frappe.set_user(PLAIN_USER)
			get_year_recap()
			frappe.set_user("test@example.com")
			get_year_recap()
			mark_year_recap_viewed()
			frappe.set_user(PLAIN_USER)
			self.assertIs(get_year_recap()["viewed"], False)

	def test_marking_viewed_without_a_row_is_quiet(self):
		mark_year_recap_viewed()
		self.assertEqual(self._rows(), [])

	def test_marking_viewed_outside_the_window_is_quiet(self):
		with self._site_returns():
			get_year_recap()
		with patch("raven.api.year_recap.recap_today", return_value=FUTURE_JANUARY):
			mark_year_recap_viewed()
		self.assertEqual(self._viewed(), 0)

	def test_store_survives_existing_row(self):
		with self._site_returns():
			get_year_recap()
		filters = {"year": YEAR, "user": "test@example.com"}
		_store(None, filters, {"people": []}, now_datetime())
		self.assertEqual(len(self._rows()), 1)

	def test_store_survives_timestamp_mismatch(self):
		with patch("frappe.model.document.Document.save", side_effect=frappe.TimestampMismatchError):
			stats_value = _user_stats(YEAR)
		self.assertIn("people", stats_value)

	def test_api_runs_without_ignore_permissions(self):
		frappe.set_user(PLAIN_USER)
		with self._site_returns():
			result = get_year_recap()
		self.assertIn("people", result)
		self.assertEqual(
			frappe.db.get_value("Raven Year Recap", self._rows(PLAIN_USER)[0].name, "owner"), PLAIN_USER
		)

	def test_row_for_another_user_is_rejected(self):
		frappe.set_user(PLAIN_USER)
		doc = frappe.get_doc(
			{"doctype": "Raven Year Recap", "year": YEAR, "user": "test@example.com", "data": "{}"}
		)
		with self.assertRaises(frappe.PermissionError):
			doc.insert()

	def _recap_row_for(self, user):
		frappe.set_user(user)
		name = (
			frappe.get_doc({"doctype": "Raven Year Recap", "year": YEAR, "user": user, "data": "{}"})
			.insert()
			.name
		)
		frappe.set_user("Administrator")
		return name

	def test_recap_rows_are_private_to_their_user(self):
		mine = self._recap_row_for("test@example.com")
		theirs = self._recap_row_for(PLAIN_USER)
		frappe.set_user("test@example.com")
		self.assertEqual(frappe.get_list("Raven Year Recap", pluck="name"), [mine])
		self.assertFalse(frappe.has_permission("Raven Year Recap", doc=theirs, ptype="read"))

	def test_system_manager_cannot_read_another_users_recap(self):
		theirs = self._recap_row_for(PLAIN_USER)
		frappe.get_doc("User", "test@example.com").add_roles("System Manager")
		frappe.set_user("test@example.com")
		self.assertFalse(frappe.has_permission("Raven Year Recap", doc=theirs, ptype="read"))
		self.assertEqual(frappe.get_list("Raven Year Recap", pluck="name"), [])

	def test_administrator_can_open_a_row_but_get_list_applies_the_hook(self):
		theirs = self._recap_row_for(PLAIN_USER)
		self.assertTrue(frappe.has_permission("Raven Year Recap", doc=theirs, ptype="read"))
		self.assertEqual(frappe.get_list("Raven Year Recap", filters={"year": YEAR}), [])


class TestWillHaveRecap(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("test@example.com")
		frappe.cache.delete_value(site_stats.count_cache_key(YEAR))
		self.today = patch("raven.api.year_recap.recap_today", return_value=DECEMBER_26)
		self.today.start()

	def tearDown(self):
		self.today.stop()
		frappe.cache.delete_value(site_stats.count_cache_key(YEAR))
		frappe.set_user("Administrator")

	def _count(self, value):
		return patch("raven.year_recap.site_stats._threshold_row_exists", return_value=value)

	def test_below_threshold_does_not_qualify(self):
		with self._count(False):
			self.assertFalse(will_have_recap()["qualifies"])

	def test_at_threshold_qualifies(self):
		with self._count(True):
			self.assertTrue(will_have_recap()["qualifies"])

	def test_returns_year_from_recap_today(self):
		with self._count(True):
			self.assertEqual(will_have_recap()["year"], YEAR)

	def test_opens_at_is_dec_20_in_site_time_zone(self):
		with self._count(True), patch(
			"raven.api.year_recap.get_system_timezone", return_value="Asia/Kolkata"
		):
			self.assertEqual(will_have_recap()["opens_at"], "2031-12-20T00:00:00+05:30")

	def test_reports_whether_the_recap_was_viewed(self):
		with self._count(True):
			self.assertIs(will_have_recap()["viewed"], False)
			row = {"doctype": "Raven Year Recap", "year": YEAR, "user": "test@example.com", "data": "{}"}
			recap = frappe.get_doc({**row, "viewed": 1}).insert()
			self.assertIs(will_have_recap()["viewed"], True)
			recap.delete()

	def test_count_is_cached(self):
		with self._count(True) as count:
			will_have_recap()
			will_have_recap()
		count.assert_called_once()

	def test_guest_is_rejected(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			frappe.is_whitelisted(will_have_recap)


class TestYearRecapRoleGate(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.user = frappe.get_doc(
			{"doctype": "User", "email": "recap-outsider@example.com", "first_name": "Outsider"}
		).insert()
		frappe.set_user(self.user.name)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def test_users_without_the_raven_user_role_are_rejected(self):
		for endpoint in (get_year_recap, will_have_recap):
			with self.assertRaises(frappe.PermissionError):
				endpoint()

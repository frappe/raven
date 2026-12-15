from datetime import date, datetime
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import getdate

from raven.year_recap.window import is_stale, recap_today, recap_year, year_bounds


class TestYearRecapWindow(IntegrationTestCase):
	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")

	def test_window_dates(self):
		self.assertEqual(recap_year(date(2026, 12, 19)), None)
		self.assertEqual(recap_year(date(2026, 12, 20)), 2026)
		self.assertEqual(recap_year(date(2026, 12, 31)), 2026)
		self.assertEqual(recap_year(date(2027, 1, 5)), 2026)
		self.assertEqual(recap_year(date(2027, 1, 6)), None)
		self.assertEqual(recap_year(date(2026, 7, 1)), None)
		self.assertEqual(recap_year(date(2027, 1, 1)), 2026)

	def test_year_bounds_cover_last_second(self):
		start, end = year_bounds(2026)
		self.assertEqual(start, datetime(2026, 1, 1))
		self.assertTrue(end >= datetime(2026, 12, 31, 23, 59, 59))

	def test_staleness(self):
		now = datetime(2026, 12, 28, 12)
		self.assertTrue(is_stale(None, 2026, now))
		self.assertFalse(is_stale(datetime(2026, 12, 28, 1), 2026, now))
		self.assertTrue(is_stale(datetime(2026, 12, 27, 11), 2026, now))
		self.assertTrue(is_stale(datetime(2026, 12, 31, 23), 2026, datetime(2027, 1, 1, 0, 30)))
		self.assertFalse(is_stale(datetime(2027, 1, 1, 0, 10), 2026, datetime(2027, 1, 1, 9)))
		self.assertFalse(is_stale(datetime(2026, 12, 27, 12), 2026, datetime(2026, 12, 28, 12)))
		self.assertFalse(is_stale(datetime(2027, 1, 1), 2026, datetime(2027, 1, 1, 0, 30)))
		self.assertTrue(is_stale(datetime(2026, 12, 31, 23, 59), 2026, datetime(2027, 1, 1)))

	def test_one_row_per_user_and_year(self):
		frappe.get_doc("User", "test@example.com").add_roles("Raven User")
		frappe.set_user("test@example.com")
		recap = {"doctype": "Raven Year Recap", "year": 2026, "user": "test@example.com", "data": {}}
		frappe.get_doc(recap).insert()
		with self.assertRaises(frappe.UniqueValidationError):
			frappe.get_doc(recap).insert()

	def test_deleting_a_user_deletes_their_recaps(self):
		leaver = {"doctype": "User", "email": "recap-leaver@example.com", "first_name": "Leaver"}
		user = frappe.get_doc(leaver).insert()
		user.add_roles("Raven User")
		frappe.set_user(user.name)
		frappe.get_doc({"doctype": "Raven Year Recap", "year": 2026, "user": user.name}).insert()
		frappe.set_user("Administrator")
		frappe.delete_doc("User", user.name)
		self.assertFalse(frappe.db.exists("Raven Year Recap", {"user": user.name}))

	def test_recap_today_honours_override_only_in_developer_mode(self):
		with patch.object(frappe, "conf", frappe._dict(developer_mode=1, year_recap_today="2026-12-25")):
			self.assertEqual(recap_today(), date(2026, 12, 25))
		with patch.object(frappe, "conf", frappe._dict(year_recap_today="2026-12-25")):
			self.assertEqual(recap_today(), getdate())

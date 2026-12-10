import frappe
from frappe.tests import IntegrationTestCase

from raven.year_recap.polls import poll_votes
from raven.year_recap.user_stats import build_user_stats
from raven.year_recap.window import year_bounds

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]

ME = "test@example.com"
OTHER = "test1@example.com"
THIRD = "test2@example.com"
# A year no other test writes to, so leftover site data cannot leak into counts.
YEAR = 2032
IN_YEAR = "2032-03-01 10:00:00"


class TestPollVotes(IntegrationTestCase):
	def setUp(self):
		for user in (ME, OTHER, THIRD):
			frappe.get_doc("User", user).add_roles("Raven User")
		frappe.set_user("Administrator")
		self.window = year_bounds(YEAR)

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")

	def _poll(self, is_multi_choice=0):
		doc = {
			"doctype": "Raven Poll",
			"question": "Which one?",
			"is_multi_choice": is_multi_choice,
			"options": [{"option": "A"}, {"option": "B"}, {"option": "C"}],
		}
		return frappe.get_doc(doc).insert()

	def _vote(self, poll, user, choices, creation=IN_YEAR):
		frappe.set_user(user)
		vote = frappe.get_doc(
			{
				"doctype": "Raven Poll Vote",
				"poll_id": poll.name,
				"user_id": user,
				"vote_selection": [{"option": poll.options[index].name} for index in choices],
			}
		).insert(ignore_permissions=True)
		frappe.set_user("Administrator")
		frappe.db.set_value("Raven Poll Vote", vote.name, "creation", creation, update_modified=False)

	def _stats(self):
		return poll_votes(ME, self.window)

	def test_no_votes_returns_none(self):
		self._vote(self._poll(), OTHER, [0])
		self.assertIsNone(self._stats())

	def test_counts_only_own_votes_inside_the_window(self):
		for _ in range(3):
			self._vote(self._poll(), ME, [0])
		self._vote(self._poll(), ME, [0], creation="2031-12-31 23:00:00")
		self._vote(self._poll(), OTHER, [0])
		self.assertEqual(self._stats()["voted"], 3)

	def test_with_majority(self):
		poll = self._poll()
		self._vote(poll, ME, [0])
		self._vote(poll, OTHER, [0])
		self._vote(poll, THIRD, [1])
		self.assertEqual(self._stats(), {"voted": 1, "with_majority": 1, "against_majority": 0})

	def test_against_majority(self):
		poll = self._poll()
		self._vote(poll, ME, [1])
		self._vote(poll, OTHER, [0])
		self._vote(poll, THIRD, [0])
		self.assertEqual(self._stats(), {"voted": 1, "with_majority": 0, "against_majority": 1})

	def test_tie_counts_for_neither(self):
		poll = self._poll()
		self._vote(poll, ME, [0])
		self._vote(poll, OTHER, [1])
		self.assertEqual(self._stats(), {"voted": 1, "with_majority": 0, "against_majority": 0})

	def test_multi_choice_counts_for_neither(self):
		poll = self._poll(is_multi_choice=1)
		self._vote(poll, ME, [0, 1])
		self._vote(poll, OTHER, [0])
		self.assertEqual(self._stats(), {"voted": 1, "with_majority": 0, "against_majority": 0})

	def test_only_voter_counts_for_neither(self):
		self._vote(self._poll(), ME, [0])
		self.assertEqual(self._stats(), {"voted": 1, "with_majority": 0, "against_majority": 0})

	def test_build_user_stats_carries_polls(self):
		self.assertIsNone(build_user_stats(ME, YEAR)["polls"])
		self._vote(self._poll(), ME, [0])
		self.assertEqual(build_user_stats(ME, YEAR)["polls"]["voted"], 1)

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import now_datetime

from raven.year_recap.batch import SharedData
from raven.year_recap.build import recap_data
from raven.year_recap.site_stats import refresh_site_stats


class RavenYearRecap(Document):
	def validate(self):
		if self.user != self.owner:
			frappe.throw(_("A recap can only be stored for its own user."), frappe.PermissionError)

	@frappe.whitelist()
	def rebuild(self):
		"""Builds the recap again from the data as it is now. The viewed and dismissed marks stay."""
		frappe.only_for("System Manager")
		shared = SharedData(self.year, [self.user])
		data = recap_data(self.user, shared, refresh_site_stats(self.year))
		# A System Manager can only read the row. The two computed fields are written directly.
		self.db_set({"data": frappe.as_json(data), "computed_on": now_datetime()})


def on_doctype_update():
	frappe.db.add_unique("Raven Year Recap", ["year", "user"], constraint_name="unique_year_user")

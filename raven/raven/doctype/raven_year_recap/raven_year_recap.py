import frappe
from frappe import _
from frappe.model.document import Document


class RavenYearRecap(Document):
	def validate(self):
		if self.user != self.owner:
			frappe.throw(_("A recap can only be stored for its own user."), frappe.PermissionError)


def on_doctype_update():
	frappe.db.add_unique("Raven Year Recap", ["year", "user"], constraint_name="unique_year_user")

import frappe


def execute():
	"""The setting is on by default, but settings saved before it existed hold no value for it."""
	if "show_year_recap" not in frappe.db.get_singles_dict("Raven Settings"):
		frappe.db.set_single_value("Raven Settings", "show_year_recap", 1)

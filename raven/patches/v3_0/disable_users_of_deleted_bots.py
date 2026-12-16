import frappe


def execute():
	"""Disables the users of deleted bots and takes them out of their channels."""
	deleted_bot_users = frappe.get_all(
		"Raven User", filters={"type": "Bot", "bot": ("is", "not set")}, pluck="name"
	)
	for name in deleted_bot_users:
		frappe.get_doc("Raven User", name).disable_deleted_bot()

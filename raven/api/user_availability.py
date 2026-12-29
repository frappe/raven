import frappe

from raven.utils import get_raven_room


def set_user_active():
	# Set the user's session ID in the cache
	frappe.cache().set_value(
		f"raven_user_session_{frappe.session.user}", frappe.session.user, expires_in_sec=900
	)


def set_user_inactive():
	# Remove the user's session ID from the cache
	frappe.cache().delete_key(f"raven_user_session_{frappe.session.user}")


@frappe.whitelist()
def get_active_users():
	frappe.only_for("Raven User")
	# Get all the cache keys that match the pattern 'raven_user_session_*'
	user_session_keys = frappe.cache().get_keys("raven_user_session_*")
	# Decode the keys and split them to get the key name
	decoded_keys = [key.decode("utf-8").split("|")[1] for key in user_session_keys]
	# Get the user IDs from the cache
	user_ids = [frappe.cache().get_value(key) for key in decoded_keys]

	return user_ids


@frappe.whitelist()
def refresh_user_active_state(deactivate: str | bool = False) -> str:
	frappe.only_for("Raven User")
	if isinstance(deactivate, str):
		deactivate = True if deactivate.lower() == "true" else False
	if deactivate:
		set_user_inactive()
	else:
		set_user_active()

	# Every Raven user's app is in this room. The site-wide room only holds Desk users.
	frappe.publish_realtime(
		"raven:user_active_state_updated",
		{"user": frappe.session.user, "active": not deactivate},
		room=get_raven_room(),
	)

	return "ok"

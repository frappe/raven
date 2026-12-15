import frappe


@frappe.whitelist(methods=["POST"])
def log_out_other_devices(keep_push_token: str | None = None) -> None:
	"""Sign the caller out of the Raven app on their other devices.

	The web app calls this after a password change that logs out other sessions.
	Frappe ends browser sessions only. A phone with the Raven app would stay signed in
	and keep getting push notifications.
	"""
	user = frappe.session.user
	revoke_app_tokens(user)
	remove_push_tokens(user, keep_fcm_token=keep_push_token)


def revoke_app_tokens(user: str) -> None:
	"""Revoke the user's tokens for Raven's OAuth client. The mobile app signs in with these."""
	client = frappe.db.get_single_value("Raven Settings", "oauth_client")
	if not client:
		return

	frappe.db.set_value(
		"OAuth Bearer Token", {"user": user, "client": client, "status": "Active"}, "status", "Revoked"
	)


def remove_push_tokens(user: str, keep_fcm_token: str | None = None) -> None:
	"""Delete the user's push subscriptions, except this device's; on_trash unsubscribes each one."""
	filters = {"user": user}
	if keep_fcm_token:
		filters["fcm_token"] = ("!=", keep_fcm_token)

	for name in frappe.get_all("Raven Push Token", filters=filters, pluck="name"):
		frappe.delete_doc("Raven Push Token", name)

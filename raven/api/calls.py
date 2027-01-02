import frappe

from raven.calls.connection import CallConnection
from raven.calls.counts import count_people_in_calls
from raven.calls.settings import CallSettings
from raven.calls.webhook import FlockWebhook
from raven.raven_channel_management.doctype.raven_call.raven_call import find_live_call


@frappe.whitelist(methods=["POST"])
def join(channel_id: str, endpoint: str) -> dict:
	"""Join the channel's call, or start one."""
	return CallConnection(endpoint).join(channel_id)


@frappe.whitelist(methods=["POST"])
def renew(call: str, endpoint: str) -> dict:
	"""A fresh grant to stay in this call. Never starts a new one."""
	document = frappe.get_doc("Raven Call", call)
	document.check_permission("read")
	return CallConnection(endpoint).renew(document)


@frappe.whitelist(methods=["GET"])
def get_live_call(channel_id: str) -> dict | None:
	"""The channel's call and who is in it, or None when nobody is."""
	frappe.has_permission("Raven Channel", "read", doc=channel_id, throw=True)
	return find_live_call(channel_id) if CallSettings().enabled else None


@frappe.whitelist(methods=["GET"])
def get_live_call_counts() -> dict[str, int]:
	"""How many people are in a call now, for each of the user's channels that has one."""
	# The role check. Which channels to include follows from the user's own memberships.
	frappe.has_permission("Raven Call", "read", throw=True)
	return count_people_in_calls(frappe.session.user) if CallSettings().enabled else {}


# Flock signs each event, and sends many from one address.
# nosemgrep: guest-whitelisted-method
@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def flock_webhook() -> None:
	"""Call events from Flock: who joined, who left, and when the call ended."""
	FlockWebhook(
		body=frappe.request.get_data(),
		timestamp=frappe.get_request_header("x-flock-timestamp"),
		signature=frappe.get_request_header("x-flock-signature"),
	).process()

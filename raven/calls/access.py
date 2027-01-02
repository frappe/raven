import frappe
from frappe import _

from raven.calls.settings import CallSettings
from raven.utils import get_channel_members


def validate_can_join(channel_id: str) -> None:
	"""Reading a channel is enough to see its call. Joining needs membership."""
	if not CallSettings().enabled:
		frappe.throw(_("Calls are turned off on this site."))

	frappe.has_permission("Raven Channel", "read", doc=channel_id, throw=True)
	members = get_channel_members(channel_id)
	if frappe.session.user not in members:
		frappe.throw(_("Join this channel before you join its call."), frappe.PermissionError)

	channel = frappe.get_cached_doc("Raven Channel", channel_id)
	if channel.is_archived:
		frappe.throw(_("This channel is archived."))
	if channel.is_thread or channel.is_self_message or has_bot(channel, members):
		frappe.throw(_("Calls are not available here."))


def has_bot(channel, members: dict) -> bool:
	"""A bot can't join, so a direct message with one has nobody to talk to."""
	if members[frappe.session.user].type == "Bot":
		return True
	return bool(channel.is_direct_message) and any(
		member.type == "Bot" for member in members.values()
	)

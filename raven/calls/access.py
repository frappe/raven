import frappe
from frappe import _

from raven.calls.settings import CallSettings
from raven.utils import get_channel_members


def get_joinable_channel(channel_id: str):
	"""Reading a channel is enough to see its call. Joining needs membership.

	Every refusal is a PermissionError, which tells the web app to stop renewing.
	"""
	if not CallSettings().enabled:
		frappe.throw(_("Calls are turned off on this site."), frappe.PermissionError)

	# From here on only channel.name: the database also finds an ID in another letter case.
	# Not cached: the cache keeps a deleted channel under an ID in another case.
	channel = frappe.get_doc("Raven Channel", channel_id)
	channel.check_permission("read")
	members = get_channel_members(channel.name)
	if frappe.session.user not in members:
		frappe.throw(_("Join this channel before you join its call."), frappe.PermissionError)

	if channel.is_archived:
		frappe.throw(_("This channel is archived."), frappe.PermissionError)
	if channel.is_thread or has_nobody_to_call(channel, members):
		frappe.throw(_("Calls are not available here."), frappe.PermissionError)
	return channel


def has_nobody_to_call(channel, members: dict) -> bool:
	"""Bots can't join. A direct message can also be with yourself or someone deactivated."""
	if members[frappe.session.user].type == "Bot":
		return True
	people = [member for member in members.values() if member.type != "Bot"]
	return bool(channel.is_direct_message) and len(people) < 2

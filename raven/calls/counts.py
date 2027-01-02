import frappe
from frappe.query_builder.functions import Count

from raven.utils import get_channel_members


def count_people_in_calls(user: str) -> dict[str, int]:
	"""People in the live call of each channel this user is a member of, without the empty ones.

	Starts from the user's own memberships, so other channels never show up.
	"""
	member = frappe.qb.DocType("Raven Channel Member")
	channel = frappe.qb.DocType("Raven Channel")
	call = frappe.qb.DocType("Raven Call")
	participant = frappe.qb.DocType("Raven Call Participant")
	rows = (
		frappe.qb.from_(member)
		.join(channel)
		.on(channel.name == member.channel_id)
		.join(call)
		.on(call.channel_id == channel.name)
		.left_join(participant)
		.on((participant.parent == call.name) & participant.left_at.isnull())
		.select(call.channel_id, Count(participant.user).distinct())
		.where((member.user_id == user) & (channel.is_archived == 0) & (call.status == "Live"))
		.groupby(call.name, call.channel_id, call.creation)
		.orderby(call.creation)
		.run()
	)
	# The newest call comes last and wins, as in find_live_call.
	return {channel_id: people for channel_id, people in dict(rows).items() if people}


def publish_people_count(channel_id: str, people: int) -> None:
	"""Sent to each member, not to the channel's room, which people who only read it can join."""
	for user in get_enabled_people(channel_id):
		frappe.publish_realtime(
			"raven_call_count_updated",
			{"channel_id": channel_id, "people": people},
			user=user,
			after_commit=True,
		)


def get_enabled_people(channel_id: str) -> list[str]:
	"""Members without bots and disabled users. The member cache can still list someone just disabled."""
	members = list(get_channel_members(channel_id))
	if not members:
		return []
	return frappe.get_all(
		"Raven User",
		filters={"name": ("in", members), "type": "User", "enabled": 1},
		pluck="name",
	)

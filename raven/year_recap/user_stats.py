from collections import Counter

import frappe
from frappe.query_builder import DocType
from frappe.query_builder.functions import Count, Max

from raven.year_recap.window import human_messages, year_bounds

ALLY_LIMIT = 4
CHANNEL_LIMIT = 5
REACTION_LIMIT = 3
PREVIEW_LENGTH = 280


def build_user_stats(user: str, year: int) -> dict:
	"""Personal recap numbers for one user and calendar year."""
	window = year_bounds(year)
	channels = _top_channels(user, window)
	return {
		"your_ravens": _count_messages(user, window),
		"allies": _allies(user, window),
		"channel": channels[0] if channels else None,
		"channels": [_without_private(row) for row in channels[:CHANNEL_LIMIT]],
		"cheered": _cheered(user, window),
	}


def _without_private(row: dict) -> dict:
	return {key: row[key] for key in ("name", "channel_name", "type", "count")}


def _count_messages(user: str, window) -> int:
	message = DocType("Raven Message")
	query = frappe.qb.from_(message).select(Count(message.name)).where(message.owner == user)
	return human_messages(query, message, window).run()[0][0]


def _allies(user: str, window) -> list[dict]:
	partners = _dm_partners(user)
	if not partners:
		return []
	message = DocType("Raven Message")
	query = (
		frappe.qb.from_(message)
		.select(message.channel_id, Count(message.name))
		.where(message.channel_id.isin(list(partners)))
		.groupby(message.channel_id)
	)
	rows = human_messages(query, message, window).run()
	allies = [{**partners[channel], "count": count} for channel, count in rows]
	return sorted(allies, key=_ally_rank)[:ALLY_LIMIT]


def _ally_rank(ally: dict) -> tuple:
	"""Most messages first, then most recent activity, then user id."""
	activity = ally["last_activity"]
	return (-ally["count"], -activity.timestamp() if activity else float("inf"), ally["user"])


def _dm_partners(user: str) -> dict[str, dict]:
	"""DM channel name to its partner's profile, skipping bots and disabled users."""
	member = DocType("Raven Channel Member")
	channel = DocType("Raven Channel")
	profile = DocType("Raven User")
	partner_id = (
		frappe.qb.terms.Case()
		.when(channel.dm_user_1 == user, channel.dm_user_2)
		.else_(channel.dm_user_1)
	)
	rows = (
		frappe.qb.from_(member)
		.join(channel)
		.on(channel.name == member.channel_id)
		.join(profile)
		.on(profile.name == partner_id)
		.select(
			channel.name,
			channel.last_message_timestamp,
			profile.name,
			profile.full_name,
			profile.first_name,
			profile.user_image,
		)
		.where(
			(member.user_id == user)
			& (channel.is_direct_message == 1)
			& (channel.is_self_message == 0)
			& (profile.enabled == 1)
			& (profile.type != "Bot")
		)
		.run()
	)
	return {
		name: {
			"user": partner,
			"full_name": full_name,
			"first_name": first_name,
			"image": image,
			"last_activity": last_activity,
		}
		for name, last_activity, partner, full_name, first_name, image in rows
	}


def _top_channels(user: str, window) -> list[dict]:
	"""Non-DM channels ranked by the user's messages plus reactions given."""
	scores = Counter(_resolve_threads(_messages_by_channel(user, window)))
	scores.update(_resolve_threads(_reactions_by_channel(user, window)))
	details = _channel_details(list(scores))
	ranked = sorted(details, key=lambda name: (-scores[name], name))
	return [{**details[name], "count": scores[name]} for name in ranked]


def _messages_by_channel(user: str, window) -> dict[str, int]:
	message = DocType("Raven Message")
	query = (
		frappe.qb.from_(message)
		.select(message.channel_id, Count(message.name))
		.where(message.owner == user)
		.groupby(message.channel_id)
	)
	return dict(human_messages(query, message, window).run())


def _reactions_by_channel(user: str, window) -> dict[str, int]:
	reaction = DocType("Raven Message Reaction")
	return dict(
		frappe.qb.from_(reaction)
		.select(reaction.channel_id, Count(reaction.name))
		.where((reaction.owner == user) & reaction.creation.between(window[0], window[1]))
		.groupby(reaction.channel_id)
		.run()
	)


def _thread_parents(names: list[str]) -> dict[str, str | None]:
	"""Thread channel name to its parent message's channel (None when the parent is gone)."""
	threads = frappe.get_all("Raven Channel", {"name": ("in", names), "is_thread": 1}, pluck="name")
	parents = dict(
		frappe.get_all(
			"Raven Message",
			{"name": ("in", threads)},
			["name", "channel_id"],
			as_list=True,
		)
	)
	return {thread: parents.get(thread) for thread in threads}


def _resolve_threads(counts: dict[str, int]) -> Counter:
	"""Move counts of thread channels onto the channel of their parent message."""
	if not counts:
		return Counter()
	parents = _thread_parents(list(counts))
	resolved = Counter()
	for channel, count in counts.items():
		target = parents.get(channel, channel)
		if target:
			resolved[target] += count
	return resolved


def _channel_details(names: list[str]) -> dict[str, dict]:
	"""Channel facts keyed by name, for non-DM channels only."""
	if not names:
		return {}
	channel = DocType("Raven Channel")
	workspace = DocType("Raven Workspace")
	rows = (
		frappe.qb.from_(channel)
		.left_join(workspace)
		.on(workspace.name == channel.workspace)
		.select(channel.name, channel.channel_name, channel.type, workspace.type)
		.where(channel.name.isin(names) & (channel.is_direct_message == 0))
		.run()
	)
	return {
		name: {
			"name": name,
			"channel_name": channel_name,
			"type": channel_type,
			"private": "Private" in (channel_type, workspace_type),
		}
		for name, channel_name, channel_type, workspace_type in rows
	}


def _cheered(user: str, window) -> dict | None:
	message = DocType("Raven Message")
	reaction = DocType("Raven Message Reaction")
	channel = DocType("Raven Channel")
	query = (
		frappe.qb.from_(message)
		.join(reaction)
		.on(reaction.message == message.name)
		.select(message.name, message.channel_id, Count(reaction.name))
		.join(channel)
		.on(channel.name == message.channel_id)
		.where((message.owner == user) & (channel.is_self_message == 0))
		.groupby(message.name, message.channel_id)
		.orderby(Count(reaction.name), order=frappe.qb.desc)
		.orderby(message.creation, order=frappe.qb.desc)
		.orderby(message.name)
		.limit(1)
	)
	rows = human_messages(query, message, window).run()
	if not rows:
		return None
	name, channel, count = rows[0]
	return {
		"message": name,
		"text": _preview(name),
		**_display_channel(channel),
		"count": count,
		"reactions": _reaction_breakdown(name),
	}


def _display_channel(channel: str) -> dict:
	"""Channel name (None in a DM) and DM flag, with a thread shown as its parent's channel."""
	channel = _thread_parents([channel]).get(channel, channel)
	facts = channel and frappe.get_cached_value(
		"Raven Channel", channel, ["channel_name", "is_direct_message"], as_dict=True
	)
	if not facts:
		return {"channel_name": None, "in_direct_message": False}
	is_dm = bool(facts.is_direct_message)
	return {"channel_name": None if is_dm else facts.channel_name, "in_direct_message": is_dm}


def _preview(message_name: str) -> str:
	text = frappe.get_doc("Raven Message", message_name).get_notification_message_content()
	return (text or "")[:PREVIEW_LENGTH]


def _reaction_breakdown(message_name: str) -> list[dict]:
	reaction = DocType("Raven Message Reaction")
	rows = (
		frappe.qb.from_(reaction)
		.select(Max(reaction.reaction), Max(reaction.is_custom), Count(reaction.name))
		.where(reaction.message == message_name)
		# Emoji collate as equal in `reaction`; the escaped form tells them apart.
		.groupby(reaction.reaction_escaped)
		.orderby(Count(reaction.name), order=frappe.qb.desc)
		.limit(REACTION_LIMIT)
		.run()
	)
	return [
		{"emoji": emoji, "is_custom": is_custom, "count": count} for emoji, is_custom, count in rows
	]

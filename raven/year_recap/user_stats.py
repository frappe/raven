from collections import Counter

import frappe
from frappe.query_builder import DocType
from frappe.query_builder.functions import Count, Max, Min

from raven.year_recap.batch import SharedData
from raven.year_recap.polls import poll_votes
from raven.year_recap.shared_stats import shared_images, shared_links
from raven.year_recap.window import human_messages

PEOPLE_LIMIT = 5
CHANNEL_LIMIT = 5
PREVIEW_LENGTH = 280


def build_user_stats(user: str, year: int, shared: SharedData | None = None) -> dict:
	"""Personal recap numbers for one user and calendar year. `shared` is the batch's bulk data."""
	shared = shared or SharedData(year, [user])
	window = shared.window
	messages = _messages_by_channel(user, window)
	channels = _top_channels(user, shared, messages)
	return {
		"your_messages": sum(messages.values()),
		"people": _people(user, shared),
		"channels": channels[:CHANNEL_LIMIT],
		"most_reacted": _most_reacted(user, shared),
		"images": shared_images(user, shared),
		"links": shared_links(user, window),
		"polls": poll_votes(user, window, shared.ignored_polls),
	}


def _people(user: str, shared) -> list[dict]:
	partners = shared.dm_partners(user)
	if not partners:
		return []
	message = DocType("Raven Message")
	query = (
		frappe.qb.from_(message)
		.select(message.channel_id, Count(message.name))
		.where(message.channel_id.isin(list(partners)))
		.groupby(message.channel_id)
	)
	rows = human_messages(query, message, shared.window).run()
	people = [{**partners[channel], "count": count} for channel, count in rows]
	return sorted(people, key=_person_rank)[:PEOPLE_LIMIT]


def _person_rank(person: dict) -> tuple:
	"""Most messages first, then most recent activity, then user id."""
	activity = person["last_activity"]
	return (-person["count"], -activity.timestamp() if activity else float("inf"), person["user"])


def _top_channels(user: str, shared, messages: dict[str, int]) -> list[dict]:
	"""Non-DM channels ranked by the user's messages plus reactions given."""
	raw = Counter(messages)
	raw.update(_reactions_by_channel(user, shared.window))
	scores = _resolve_threads(raw, shared.channels)
	details = _channel_details(list(scores), shared.channels)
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


def _resolve_threads(counts: dict[str, int], channels) -> Counter:
	"""Move counts of thread channels onto the channel of their parent message."""
	channels.load(counts)
	resolved = Counter()
	for channel, count in counts.items():
		target = channels.parent_of(channel)
		if target:
			resolved[target] += count
	return resolved


def _channel_details(names: list[str], channels) -> dict[str, dict]:
	"""Channel facts keyed by name, for non-DM channels only."""
	known = {name: channels.get(name) for name in names}
	return {
		name: {
			"name": name,
			"channel_name": facts.channel_name,
			"type": facts.type,
			"private": channels.is_private(facts),
		}
		for name, facts in known.items()
		if facts and not facts.is_direct_message
	}


def _most_reacted(user: str, shared) -> dict | None:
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
		.where((message.owner == user) & (channel.is_self_message == 0) & _can_be_shown(reaction))
		.groupby(message.name, message.channel_id)
		.orderby(Count(reaction.name), order=frappe.qb.desc)
		.orderby(message.creation, order=frappe.qb.desc)
		.orderby(message.name)
		.limit(1)
	)
	rows = human_messages(query, message, shared.window).run()
	if not rows:
		return None
	name, channel, count = rows[0]
	return {
		"message": name,
		**_message_body(name, channel, user, shared),
		**_display_channel(channel, shared.channels),
		"count": count,
		"reactions": _reaction_breakdown(name),
	}


def _display_channel(channel: str, channels) -> dict:
	"""Channel name (None in a DM) and DM flag, with a thread shown as its parent's channel."""
	facts = channels.get(channels.parent_of(channel))
	if not facts:
		return {"channel_name": None, "in_direct_message": False}
	is_dm = bool(facts.is_direct_message)
	return {"channel_name": None if is_dm else facts.channel_name, "in_direct_message": is_dm}


def _message_body(name: str, channel: str, user: str, shared) -> dict:
	"""The message's own words, and its picture while the user can still read its channel."""
	message_type, text, content, file = frappe.db.get_value(
		"Raven Message", name, ["message_type", "text", "content", "file"]
	)
	is_image = message_type == "Image"
	# An image without a typed caption keeps its file name in content.
	words = "" if is_image and not text else content or ""
	shows_picture = is_image and shared.can_read(user, channel)
	return {"text": words[:PREVIEW_LENGTH], "file": file if shows_picture else None}


def _can_be_shown(reaction):
	"""Every standard emoji, and a custom one whose picture a custom emoji still has."""
	emoji = DocType("Raven Custom Emoji")
	return (reaction.is_custom == 0) | reaction.reaction.isin(
		frappe.qb.from_(emoji).select(emoji.image)
	)


def _reaction_breakdown(message_name: str) -> list[dict]:
	reaction = DocType("Raven Message Reaction")
	rows = (
		frappe.qb.from_(reaction)
		.select(Max(reaction.reaction), reaction.is_custom, Count(reaction.name))
		.where((reaction.message == message_name) & _can_be_shown(reaction))
		# Emoji collate as equal in `reaction`; the escaped form tells them apart.
		# A custom emoji's escaped form is its name, which a standard reaction can share.
		.groupby(reaction.reaction_escaped, reaction.is_custom)
		.orderby(Count(reaction.name), order=frappe.qb.desc)
		.orderby(Min(reaction.creation), order=frappe.qb.asc)
		.run()
	)
	return [
		{"emoji": emoji, "is_custom": is_custom, "count": count} for emoji, is_custom, count in rows
	]

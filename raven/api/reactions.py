import json

import frappe
from frappe import _

from raven.utils import is_channel_member


@frappe.whitelist(methods=["POST"])
def react(message_id: str, reaction: str, is_custom: bool = False, emoji_name: str = None):
	"""
	API to react/unreact to a message.
	Checks if the user can react to the message
	First checks if the user has already reacted to the message.
	If yes, then unreacts (deletes), else reacts (creates).
	"""

	if not frappe.has_permission("Raven Message", doc=message_id, ptype="read"):
		frappe.throw(_("You do not have permission to react to this message"), frappe.PermissionError)

	channel_id = frappe.get_cached_value("Raven Message", message_id, "channel_id")

	if is_custom:
		# The reaction is a custom emoji with a URL
		reaction_escaped = emoji_name
	else:
		reaction_escaped = reaction.encode("unicode-escape").decode("utf-8").replace("\\u", "")
	user = frappe.session.user

	try:
		# Try to insert the reaction first
		frappe.get_doc(
			{
				"doctype": "Raven Message Reaction",
				"reaction": reaction,
				"message": message_id,
				"channel_id": channel_id,
				"owner": user,
				"is_custom": is_custom,
				"reaction_escaped": reaction_escaped,
			}
		).insert(ignore_permissions=True)

		return "Ok"

	except frappe.exceptions.UniqueValidationError:
		# If the reaction already exists, delete it
		frappe.db.delete(
			"Raven Message Reaction",
			filters={"message": message_id, "owner": user, "reaction_escaped": reaction_escaped},
		)

		# frappe.db.delete is a raw SQL delete — it runs NO document hooks, so
		# RavenMessageReaction.after_delete never fires on this path and the
		# message owner's client was never told to update its notification
		# badge (the count stuck until the next focus/reconnect reconcile).
		# Publish the same event here.
		notify_message_owner(message_id, removed=True)

		# Hook to trigger when delete reaction
		for fn in frappe.get_hooks("raven_message_reaction_after_delete"):
			frappe.get_attr(fn)(message_id)

		calculate_message_reaction(message_id, channel_id)

		return "Ok"
	except Exception as e:
		frappe.throw(_("Error reacting to message {0}").format(str(e)))


def notify_message_owner(message_id: str, removed: bool = False):
	"""
	Tell the owner of a message that someone else reacted to it, or took a reaction back.
	Their client keeps the notification badge from these events.

	A bot message gets no event. Its owner is the user the bot posts as, and
	reactions to it are not that user's notifications.

	`removed`: the client can't know whether the message still has other unread
	reactions, so it fetches its unread set again instead of dropping the id.
	"""
	message = frappe.get_cached_value(
		"Raven Message", message_id, ["owner", "is_bot_message"], as_dict=True
	)
	if not message or message.is_bot_message or message.owner == frappe.session.user:
		return

	frappe.publish_realtime(
		"raven_reaction_notification",
		{"message_id": message_id, "removed": True} if removed else {"message_id": message_id},
		user=message.owner,
		after_commit=True,
	)


def calculate_message_reaction(message_id, channel_id: str = None, do_not_publish: bool = False):

	reactions = frappe.get_all(
		"Raven Message Reaction",
		fields=["owner", "reaction", "is_custom", "reaction_escaped"],
		filters={"message": message_id},
		order_by="creation",
	)

	total_reactions = {}

	for reaction_item in reactions:
		item_key = reaction_item.reaction_escaped if reaction_item.is_custom else reaction_item.reaction
		if item_key in total_reactions:
			existing_reaction = total_reactions[item_key]
			new_users = set(existing_reaction.get("users"))
			new_users.add(reaction_item.owner)
			total_reactions[item_key] = {
				"count": len(new_users),
				"users": list(new_users),
				"reaction": reaction_item.reaction,
				"is_custom": reaction_item.is_custom,
			}

		else:
			total_reactions[item_key] = {
				"count": 1,
				"users": [reaction_item.owner],
				"reaction": reaction_item.reaction,
				"is_custom": reaction_item.is_custom,
			}
	frappe.db.set_value(
		"Raven Message",
		message_id,
		"message_reactions",
		json.dumps(total_reactions, indent=4),
		update_modified=False,
	)

	if do_not_publish:
		return

	frappe.publish_realtime(
		"message_reacted",
		{
			"channel_id": channel_id,
			"sender": frappe.session.user,
			"message_id": message_id,
			"reactions": json.dumps(total_reactions),
		},
		doctype="Raven Channel",
		docname=channel_id,  # Adding this to automatically add the room for the event via Frappe
		after_commit=False,
	)


@frappe.whitelist(methods=["GET"])
def most_used_reactions(limit: int = 6):
	"""
	The current user's most-used reactions over the past 3 months — feeds the
	quick-emoji suggestions in preferences. Removed reactions don't count
	(un-reacting deletes the row), which is the better "your emojis" signal.
	"""
	from frappe.query_builder import Order
	from frappe.query_builder.functions import Count

	reaction = frappe.qb.DocType("Raven Message Reaction")
	return (
		frappe.qb.from_(reaction)
		.select(
			reaction.reaction,
			reaction.is_custom,
			reaction.reaction_escaped,
			Count(reaction.name).as_("uses"),
		)
		.where(reaction.owner == frappe.session.user)
		.where(reaction.creation > frappe.utils.add_to_date(frappe.utils.now_datetime(), months=-3))
		.groupby(reaction.reaction, reaction.is_custom, reaction.reaction_escaped)
		.orderby(Count(reaction.name), order=Order.desc)
		# Clamp to 1..6 — a zero or negative limit would reach SQL as-is and
		# either return nothing or error.
		.limit(max(min(frappe.utils.cint(limit), 6), 1))
	).run(as_dict=True)

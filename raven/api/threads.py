import frappe
from frappe import _
from frappe.query_builder import Order
from frappe.query_builder.functions import Coalesce, Count

from raven.api.raven_channel import get_peer_user_id_from_dm_users, is_channel_member
from raven.api.raven_message import attach_voice_payloads
from raven.api.search import MAX_PAGE_SIZE
from raven.utils import (
	create_members_added_system_message,
	get_channel_members,
	get_thread_reply_count,
)


@frappe.whitelist(methods=["GET"])
def get_number_of_replies(thread_id: str):
	"""
	Get the number of replies in a thread
	"""
	return get_thread_reply_count(thread_id)


@frappe.whitelist(methods=["GET"])
def get_thread_details(thread_id: str):
	"""
	Get the members and count of messages in a thread
	"""
	if not frappe.has_permission(doctype="Raven Message", doc=thread_id, ptype="read"):
		frappe.throw(_("You do not have permission to read this thread."), frappe.PermissionError)

	return {
		"members": get_channel_members(thread_id),
		"message_count": get_thread_reply_count(thread_id),
	}


@frappe.whitelist(methods=["GET"])
def get_channel_threads(
	channel_id: str,
	limit: int = 50,
	cursor_creation: str | None = None,
	cursor_id: str | None = None,
	owner: str | None = None,
):
	"""A channel's thread roots, newest first. Pass the last row's creation and name for the next page."""
	if bool(cursor_creation) != bool(cursor_id):
		# Paging by creation alone skips rows that share a timestamp.
		frappe.throw(_("Pass both cursor_creation and cursor_id"), frappe.ValidationError)
	# Same single-channel access check the message stream uses.
	if not frappe.has_permission(doctype="Raven Channel", doc=channel_id, ptype="read"):
		frappe.throw(_("You do not have permission to access this channel"), frappe.PermissionError)

	message = frappe.qb.DocType("Raven Message")
	query = (
		frappe.qb.from_(message)
		.select(
			message.name,
			message.content,
			message.owner.as_("author"),
			message.creation,
		)
		.where((message.channel_id == channel_id) & (message.is_thread == 1))
		.orderby(message.creation, order=Order.desc)
		.orderby(message.name, order=Order.desc)
		.limit(max(1, min(int(limit), MAX_PAGE_SIZE)))
	)
	if cursor_creation:
		query = query.where(
			(message.creation < cursor_creation)
			| ((message.creation == cursor_creation) & (message.name < cursor_id))
		)
	if owner:
		# A bot's message is stored under whoever triggered the bot, so leave those out.
		query = query.where((message.owner == owner) & (message.is_bot_message == 0))
	return query.run(as_dict=True)


@frappe.whitelist(methods=["GET"])
def get_all_threads(
	workspace: str = None,
	content: str = None,
	channel_id: str = None,
	is_ai_thread: int = 0,
	start_after: int = 0,
	limit: int = 10,
	only_show_unread: bool = False,
	fetch_members: bool = True,
):
	"""
	Get all the threads in which the user is a participant
	(We are not fetching the messages inside a thread here, just the main thread message,
	We will fetch the messages inside a thread when the user clicks on 'View Thread')
	"""

	# Fetch all channels in which is_thread = 1 and the current user is a member

	channel = frappe.qb.DocType("Raven Channel")
	channel_member = frappe.qb.DocType("Raven Channel Member")
	message = frappe.qb.DocType("Raven Message").as_("message")
	thread_messages = frappe.qb.DocType("Raven Message").as_("thread_messages")

	query = (
		frappe.qb.from_(channel)
		.select(
			channel.name,
			channel.workspace,
			channel.last_message_timestamp,
			# channel.last_message_details,
			channel.is_ai_thread,
			channel.is_dm_thread,
			message.name.as_("thread_message_id"),
			message.channel_id,
			message.message_type,
			message.text,
			message.content,
			message.file,
			message.poll_id,
			message.is_bot_message,
			message.bot,
			message.hide_link_preview,
			message.link_doctype,
			message.link_document,
			message.image_height,
			message.image_width,
			message.owner,
			message.creation,
			Count(thread_messages.name).as_("reply_count"),
		)
		.left_join(message)
		.on((message.is_thread == 1) & (message.name == channel.name))
		.left_join(channel_member)
		.on(
			(channel.name == channel_member.channel_id) & (channel_member.user_id == frappe.session.user)
		)
		.left_join(thread_messages)
		.on((channel.name == thread_messages.channel_id) & (thread_messages.message_type != "System"))
		.where(channel_member.user_id == frappe.session.user)
		.where(channel.is_thread == 1)
		.where(channel.is_ai_thread == is_ai_thread)
		.limit(limit)
		.offset(start_after)
		.groupby(channel.name)
	)

	if workspace:
		query = query.where((channel.workspace == workspace) | (channel.is_dm_thread == 1))

	if content:
		query = query.where(message.content.like(f"%{content}%"))

	if channel_id and channel_id != "all":
		query = query.where(message.channel_id == channel_id)

	if only_show_unread == True or only_show_unread == "true":
		query = query.where(
			channel.last_message_timestamp > Coalesce(channel_member.last_visit, "2000-11-11")
		)

	query = query.orderby(channel.last_message_timestamp, order=Order.desc)

	threads = attach_voice_payloads(query.run(as_dict=True), id_field="thread_message_id")

	# v2 renders participants in the list, so it fetches them inline (the default). v3 sends
	# fetch_members=False and lazy-loads members per row on view (get_thread_details →
	# channelMembersStore), avoiding this per-thread get_channel_members fan-out. reply_count
	# is computed in the query above (free) either way.
	if fetch_members not in (False, "false", "False", 0, "0"):
		for thread in threads:
			if not thread["is_ai_thread"] and not thread["is_dm_thread"]:
				thread_members = get_channel_members(thread["name"])
				thread["participants"] = [{"user_id": member} for member in thread_members]

	return threads


@frappe.whitelist(methods=["GET"])
def get_other_threads(
	workspace: str = None,
	content: str = None,
	channel_id: str = None,
	is_ai_thread: int = 0,
	start_after: int = 0,
	limit: int = 10,
	fetch_members: bool = True,
):
	"""
	Get all the threads in which the user is not a participant, but is a member of the channel
	"""

	channel_member = frappe.qb.DocType("Raven Channel Member")
	thread_channel = frappe.qb.DocType("Raven Channel").as_("thread_channel")
	main_thread_message = frappe.qb.DocType("Raven Message").as_("main_thread_message")
	thread_channel_member = frappe.qb.DocType("Raven Channel Member").as_("thread_channel_member")
	thread_message = frappe.qb.DocType("Raven Message").as_("thread_message")

	# Build the query to get threads where user is not a participant but has access to main channel
	query = (
		frappe.qb.from_(thread_channel)
		.select(
			thread_channel.name,
			thread_channel.workspace,
			thread_channel.last_message_timestamp,
			# thread_channel.last_message_details,
			thread_channel.is_ai_thread,
			thread_channel.is_dm_thread,
			main_thread_message.name.as_("thread_message_id"),
			main_thread_message.channel_id,
			main_thread_message.message_type,
			main_thread_message.text,
			main_thread_message.content,
			main_thread_message.file,
			main_thread_message.poll_id,
			main_thread_message.is_bot_message,
			main_thread_message.bot,
			main_thread_message.hide_link_preview,
			main_thread_message.link_doctype,
			main_thread_message.link_document,
			main_thread_message.image_height,
			main_thread_message.image_width,
			main_thread_message.owner,
			main_thread_message.creation,
			Count(thread_message.name).as_("reply_count"),
		)
		.left_join(main_thread_message)
		.on((main_thread_message.is_thread == 1) & (main_thread_message.name == thread_channel.name))
		.left_join(thread_message)
		.on(
			(thread_channel.name == thread_message.channel_id) & (thread_message.message_type != "System")
		)
		.left_join(channel_member)
		.on(
			(main_thread_message.channel_id == channel_member.channel_id)
			& (channel_member.user_id == frappe.session.user)
		)
		.left_join(thread_channel_member)
		.on(
			(thread_channel.name == thread_channel_member.channel_id)
			& (thread_channel_member.user_id == frappe.session.user)
		)
		.where(thread_channel.is_thread == 1)
		.where(thread_channel.is_ai_thread == is_ai_thread)
		.where(channel_member.user_id == frappe.session.user)  # User must be member of main channel
		.where(thread_channel_member.user_id.isnull())  # User must NOT be member of thread channel
		.limit(limit)
		.offset(start_after)
		.groupby(thread_channel.name)
	)

	if workspace:
		query = query.where((thread_channel.workspace == workspace) | (thread_channel.is_dm_thread == 1))

	if content:
		query = query.where(main_thread_message.content.like(f"%{content}%"))

	if channel_id and channel_id != "all":
		query = query.where(main_thread_message.channel_id == channel_id)

	query = query.orderby(thread_channel.last_message_timestamp, order=Order.desc)

	threads = attach_voice_payloads(query.run(as_dict=True), id_field="thread_message_id")

	# v2 fetches members inline (default); v3 sends fetch_members=False and lazy-loads on
	# row view (see get_all_threads) to avoid the per-thread fan-out.
	if fetch_members not in (False, "false", "False", 0, "0"):
		for thread in threads:
			if not thread["is_ai_thread"] and not thread["is_dm_thread"]:
				thread_members = get_channel_members(thread["name"])
				thread["participants"] = [{"user_id": member} for member in thread_members]

	return threads


@frappe.whitelist(methods=["GET"])
def get_unread_threads(workspace: str = None, thread_id: str = None):
	"""
	Get the number of threads in which the user is a participant and has unread messages > 0
	"""

	channel = frappe.qb.DocType("Raven Channel")
	channel_member = frappe.qb.DocType("Raven Channel Member")
	message = frappe.qb.DocType("Raven Message")

	query = (
		frappe.qb.from_(channel)
		.select(
			channel.name,
			channel.workspace,
			# A batch (messages sharing message_batch_id, e.g. several files) counts as ONE
			# unread; un-batched messages fall back to their unique name.
			Count(Coalesce(message.message_batch_id, message.name)).distinct().as_("unread_count"),
		)
		.left_join(channel_member)
		.on(
			(channel.name == channel_member.channel_id) & (channel_member.user_id == frappe.session.user)
		)
		.left_join(message)
		.on(channel.name == message.channel_id)
		.where(channel.is_thread == 1)
		.where(channel.is_ai_thread == 0)
		.where(message.message_type != "System")
		.where(message.creation > Coalesce(channel_member.last_visit, "2000-11-11"))
		.where(message.owner != frappe.session.user)
		.where(channel_member.user_id == frappe.session.user)
		.groupby(channel.name)
	)

	if workspace:
		query = query.where((channel.workspace == workspace) | (channel.is_dm_thread == 1))

	if thread_id:
		query = query.where(channel.name == thread_id)

	return query.run(as_dict=True)


@frappe.whitelist(methods=["POST"])
def create_thread(message_id: str):
	"""
	A thread can be created by any user with read access to the channel in which the message has been sent.
	The thread will be created with this user as the first participant.
	(If the user is not the sender of the message, the sender will be added as the second participant)
	"""
	return make_thread(frappe.get_doc("Raven Message", message_id), creator=frappe.session.user)


def make_thread(thread_message, creator: str, ignore_permissions: bool = False):
	"""
	Convert a message to a thread with `creator` (a Raven User) as its first participant and admin.
	`create_thread` passes the session user; an incoming webhook passes its bot, so Guest never joins.
	"""
	message_id = thread_message.name
	channel_doc = frappe.get_cached_doc("Raven Channel", thread_message.channel_id)

	# Convert the message to a thread
	thread_channel = frappe.get_doc(
		{
			"doctype": "Raven Channel",
			"channel_name": message_id,
			"workspace": channel_doc.workspace,
			"type": "Private",
			"is_thread": 1,
			"is_dm_thread": channel_doc.is_direct_message,
			"description": thread_message.content,
		}
	)
	thread_channel.flags.creator = creator
	thread_channel.insert(ignore_permissions=ignore_permissions)

	users_added_to_thread = []

	# Add the author of the original message as a participant. For a bot message that is
	# the bot: its owner is whoever ran the code, or Guest for an incoming webhook.
	author = thread_message.owner
	if thread_message.is_bot_message and thread_message.bot:
		author = frappe.get_cached_value("Raven Bot", thread_message.bot, "raven_user")

	if author != creator:
		author_member = frappe.get_doc(
			{"doctype": "Raven Channel Member", "channel_id": thread_channel.name, "user_id": author}
		)
		# One combined system message for everyone added is sent below.
		author_member.flags.ignore_system_message = True
		author_member.insert(ignore_permissions=True)
		users_added_to_thread.append(author)

	else:
		# By now, the creator of the thread and the creator of the original message should be added as participants

		# In a DM channel (not self message), it is possible that the creator of the thread is also the creator of the original message
		# In this case, the creator is already a participant of the thread, but it's peer is not.

		if channel_doc.is_direct_message == 1 and not channel_doc.is_self_message:
			# Get the peer of the DM channel (from dm_user fields — no member lookup)
			peer_user_id = get_peer_user_id_from_dm_users(channel_doc, relative_to=creator)

			if peer_user_id:
				peer_member = frappe.get_doc(
					{
						"doctype": "Raven Channel Member",
						"channel_id": thread_channel.name,
						"user_id": peer_user_id,
					}
				)
				peer_member.flags.ignore_system_message = True
				peer_member.insert(ignore_permissions=True)
				users_added_to_thread.append(peer_user_id)

	# In the original message, any mentioned users should also be added as participants
	for mention in thread_message.mentions:
		if mention.user not in users_added_to_thread:
			try:
				# Check if this user is a member of the parent channel
				if is_channel_member(channel_doc.name, mention.user):
					mention_member = frappe.get_doc(
						{
							"doctype": "Raven Channel Member",
							"channel_id": thread_channel.name,
							"user_id": mention.user,
						}
					)
					mention_member.flags.ignore_system_message = True
					mention_member.insert(ignore_permissions=True)
					users_added_to_thread.append(mention.user)
			except Exception:
				pass

	# ONE combined "added A, B and n others" system message for everyone pulled into
	# the thread (original author, DM peer, mentioned users) — per-member messages
	# are suppressed on each insert above.
	if users_added_to_thread:
		create_members_added_system_message(thread_channel.name, users_added_to_thread)

	# Update the message to mark it as a thread
	thread_message.is_thread = 1
	thread_message.save(ignore_permissions=True)

	return {"channel_id": thread_message.channel_id, "thread_id": thread_channel.name}

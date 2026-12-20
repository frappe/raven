import frappe
from frappe.query_builder import DocType
from frappe.query_builder.functions import Count

from raven.year_recap.window import human_messages

SHOWN_THREADS = 3
PARTICIPANT_LIMIT = 3
TITLE_LENGTH = 120


class ThreadActivity:
	"""The replies people wrote in each thread during the year, counted once for the whole batch."""

	def __init__(self, shared):
		self.shared = shared
		# Most replies first.
		self.ranked = _reply_counts(shared.window)
		self.replies = {thread: replies for thread, _, replies in self.ranked}
		self.parents = {thread: parent for thread, parent, _ in self.ranked}
		shared.channels.load(self.parents.values())
		self.cards: dict[str, dict] = {}

	def busiest(self, user: str) -> list[dict]:
		"""The most replied-to threads in channels the user can read."""
		shown = [thread for thread, parent, _ in self.ranked if self._is_shown(user, parent)]
		return [self.card(thread) for thread in shown[:SHOWN_THREADS]]

	def joined(self, user: str) -> list[dict]:
		"""The most replied-to threads the user is a member of."""
		mine = self.shared.memberships[user] & self.replies.keys()
		shown = [thread for thread in mine if self._is_shown(user, self.parents[thread])]
		shown.sort(key=lambda thread: (-self.replies[thread], thread))
		return [self.card(thread) for thread in shown[:SHOWN_THREADS]]

	def _is_shown(self, user: str, parent: str) -> bool:
		"""Threads in direct messages are left out. The rest need read access to their channel."""
		facts = self.shared.channels.get(parent)
		return bool(facts) and not facts.is_direct_message and self.shared.can_read(user, parent)

	def card(self, thread: str) -> dict:
		"""What a slide shows for a thread. It is built once, since many users share a thread."""
		if thread not in self.cards:
			self.cards[thread] = self._card(thread)
		return self.cards[thread]

	def _card(self, thread: str) -> dict:
		root = frappe.get_doc("Raven Message", thread)
		return {
			"thread": thread,
			"title": (root.get_notification_message_content() or "")[:TITLE_LENGTH],
			"channel_name": self.shared.channels.get(self.parents[thread]).channel_name,
			"replies": self.replies[thread],
			"participants": self._participants(thread),
		}

	def _participants(self, thread: str) -> list[dict]:
		"""The thread's most active repliers, most replies first."""
		people = self.shared.people
		return [
			{"user": owner, "full_name": people[owner].full_name, "image": people[owner].user_image}
			for owner in _top_repliers(thread, self.shared.window)
			if owner in people
		]


def _reply_counts(window) -> list[tuple[str, str, int]]:
	"""Every thread with replies from people in the window: (thread, its channel, replies)."""
	thread = DocType("Raven Channel", alias="thread")
	root = DocType("Raven Message", alias="root")
	reply = DocType("Raven Message")
	count = Count(reply.name)
	query = (
		frappe.qb.from_(reply)
		.join(thread)
		.on((thread.name == reply.channel_id) & (thread.is_thread == 1))
		.join(root)
		.on(root.name == thread.name)
		.select(thread.name, root.channel_id, count)
		.groupby(thread.name, root.channel_id)
		.orderby(count, order=frappe.qb.desc)
		.orderby(thread.name)
	)
	return human_messages(query, reply, window).run()


def _top_repliers(thread: str, window) -> list[str]:
	message = DocType("Raven Message")
	count = Count(message.name)
	query = (
		frappe.qb.from_(message)
		.select(message.owner)
		.where(message.channel_id == thread)
		.groupby(message.owner)
		.orderby(count, order=frappe.qb.desc)
		.orderby(message.owner)
		.limit(PARTICIPANT_LIMIT)
	)
	return [owner for (owner,) in human_messages(query, message, window).run()]

import frappe
from frappe.query_builder import DocType

from raven.year_recap.window import human_messages

SHOWN_POLLS = 5


class TopPolls:
	"""The year's polls with votes, most votes first, fetched once for the whole batch."""

	def __init__(self, shared):
		self.shared = shared
		self.ranked = [poll for poll in _polls(shared.window) if poll.name not in shared.ignored_polls]
		self.leaders = _leading_options([poll.name for poll in self.ranked])
		shared.channels.load(poll.channel for poll in self.ranked)

	def for_user(self, user: str) -> list[dict]:
		"""The polls with the most votes in channels the user can read."""
		shown = [poll for poll in self.ranked if self._is_shown(user, poll.channel)]
		return [self._row(poll) for poll in shown[:SHOWN_POLLS]]

	def _is_shown(self, user: str, channel: str) -> bool:
		"""Polls in direct messages are left out. The rest need read access to their channel."""
		facts = self.shared.channels.get(self.shared.channels.parent_of(channel))
		return bool(facts) and not facts.is_direct_message and self.shared.can_read(user, channel)

	def _row(self, poll: dict) -> dict:
		channels = self.shared.channels
		return {
			"poll": poll.name,
			"message": poll.message,
			"question": poll.question,
			"votes": poll.total_votes,
			"channel_name": channels.get(channels.parent_of(poll.channel)).channel_name,
			"leading": self.leaders.get(poll.name),
		}


def _polls(window) -> list[dict]:
	"""Polls people posted in the window that got at least one vote."""
	message = DocType("Raven Message")
	poll = DocType("Raven Poll")
	query = (
		frappe.qb.from_(message)
		.join(poll)
		.on(poll.name == message.poll_id)
		.select(poll.name, poll.question, poll.total_votes, message.channel_id.as_("channel"))
		.select(message.name.as_("message"))
		.where(poll.total_votes > 0)
		.orderby(poll.total_votes, order=frappe.qb.desc)
		.orderby(message.creation, order=frappe.qb.desc)
	)
	return human_messages(query, message, window).run(as_dict=True)


def _leading_options(polls: list[str]) -> dict[str, dict]:
	"""Each poll's top option. A poll with a tie for first has none."""
	if not polls:
		return {}
	rows = frappe.get_all(
		"Raven Poll Option",
		{"parent": ("in", polls)},
		["parent", "option", "votes"],
		order_by="votes desc, idx asc",
	)
	ranked: dict[str, list[dict]] = {}
	for row in rows:
		ranked.setdefault(row.parent, []).append(row)
	return {poll: _leader(options) for poll, options in ranked.items() if _leader(options)}


def _leader(options: list[dict]) -> dict | None:
	"""`options` is highest first."""
	runner_up = options[1].votes if len(options) > 1 else 0
	if options[0].votes <= runner_up:
		return None
	return {"option": options[0].option, "votes": options[0].votes}

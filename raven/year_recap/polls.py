import frappe
from frappe.query_builder import DocType
from frappe.query_builder.functions import Lower

# Polls in channels with these names are daily food orders. They are left out of the recap.
IGNORED_CHANNELS = ("pantry", "pune-pantry")


def ignored_polls() -> set[str]:
	"""The polls posted in the ignored channels. The channel name is matched in any case."""
	message = DocType("Raven Message")
	channel = DocType("Raven Channel")
	query = (
		frappe.qb.from_(message)
		.join(channel)
		.on(channel.name == message.channel_id)
		.select(message.poll_id)
		.where(Lower(channel.channel_name).isin(IGNORED_CHANNELS) & (message.message_type == "Poll"))
	)
	return set(query.run(pluck=True))


def poll_votes(user: str, window, ignored: set[str]) -> dict | None:
	"""The user's votes in the window, and how many decided polls went with or against them; None without a vote."""
	choices = [choice for choice in _user_choices(user, window) if choice[0] not in ignored]
	if not choices:
		return None
	winners = _winning_options([poll for poll, _ in choices])
	with_majority = sum(
		1 for poll, options in choices if poll in winners and winners[poll] in options
	)
	decided = sum(1 for poll, _ in choices if poll in winners)
	return {
		"voted": len(choices),
		"with_majority": with_majority,
		"against_majority": decided - with_majority,
	}


def _user_choices(user: str, window) -> list[tuple[str, set[str]]]:
	"""One (poll, chosen options) pair per vote the user cast in the window."""
	vote = DocType("Raven Poll Vote")
	selection = DocType("Raven Poll Vote Selection")
	rows = (
		frappe.qb.from_(vote)
		.left_join(selection)
		.on(selection.parent == vote.name)
		.select(vote.name, vote.poll_id, selection.option)
		.where((vote.user_id == user) & vote.creation.between(window[0], window[1]))
		.run()
	)
	choices: dict[str, tuple[str, set[str]]] = {}
	for vote_name, poll_name, option in rows:
		choices.setdefault(vote_name, (poll_name, set()))[1].add(option)
	return list(choices.values())


def _winning_options(poll_names: list[str]) -> dict[str, str]:
	"""Top option of each decided poll: single choice, two or more votes, no tie for first."""
	poll = DocType("Raven Poll")
	option = DocType("Raven Poll Option")
	rows = (
		frappe.qb.from_(option)
		.join(poll)
		.on(poll.name == option.parent)
		.select(option.parent, option.name, option.votes)
		.where(option.parent.isin(poll_names) & (poll.is_multi_choice == 0))
		.orderby(option.votes, order=frappe.qb.desc)
		.run()
	)
	tallies: dict[str, list[tuple[str, int]]] = {}
	for poll_name, option_name, votes in rows:
		tallies.setdefault(poll_name, []).append((option_name, votes))
	return {name: ranked[0][0] for name, ranked in tallies.items() if _is_decided(ranked)}


def _is_decided(ranked: list[tuple[str, int]]) -> bool:
	"""Whether one option leads outright with two or more votes cast; `ranked` is highest first."""
	runner_up = ranked[1][1] if len(ranked) > 1 else 0
	return ranked[0][1] > runner_up and sum(votes for _, votes in ranked) >= 2

from collections import defaultdict
from functools import cached_property

import frappe

from raven.year_recap.channels import ChannelDirectory, facts_query
from raven.year_recap.polls import ignored_polls
from raven.year_recap.showcase import Showcase
from raven.year_recap.threads import ThreadActivity
from raven.year_recap.top_polls import TopPolls
from raven.year_recap.window import year_bounds

PROFILE_FIELDS = ["name", "full_name", "first_name", "user_image", "enabled", "type"]


class SharedData:
	"""What every recap in a batch needs. It is fetched once, then looked up in Python."""

	def __init__(self, year: int, users: list[str]):
		self.year = year
		self.window = year_bounds(year)
		self.channels = ChannelDirectory()
		self.people = {
			person.name: person for person in frappe.get_all("Raven User", fields=PROFILE_FIELDS)
		}
		self.memberships = self._memberships(users)
		self.workspaces = _workspaces(users)

	@cached_property
	def threads(self) -> ThreadActivity:
		return ThreadActivity(self)

	@cached_property
	def polls(self) -> TopPolls:
		return TopPolls(self)

	@cached_property
	def ignored_polls(self) -> set[str]:
		return ignored_polls()

	@cached_property
	def showcase(self) -> Showcase:
		return Showcase(self)

	def _memberships(self, users: list[str]) -> dict[str, set[str]]:
		"""Each user's channels and threads. Their facts go into the directory on the way."""
		member = frappe.qb.DocType("Raven Channel Member")
		query, channel = facts_query()
		joined = query.join(member).on(member.channel_id == channel.name)
		rows = joined.select(member.user_id).where(member.user_id.isin(users)).run(as_dict=True)
		self.channels.add(rows)
		memberships = defaultdict(set)
		for row in rows:
			memberships[row.user_id].add(row.name)
		return memberships

	def can_read(self, user: str, channel: str) -> bool:
		"""Raven's read rule for a channel. A thread is read through the channel it belongs to."""
		target = self.channels.parent_of(channel)
		facts = self.channels.get(target)
		if not facts:
			return False
		if facts.is_direct_message or facts.type == "Private":
			return target in self.memberships[user]
		return facts.workspace in self.workspaces[user]

	def team_picks(self, user: str) -> dict:
		"""The parts of a recap that are about the team, cut down to what this user can read."""
		busiest = self.threads.busiest(user)
		joined = self.threads.joined(user)
		return {
			"threads": busiest,
			# The second thread slide is skipped when it would repeat the first.
			"your_threads": [] if joined == busiest else joined,
			"top_polls": self.polls.for_user(user),
			**self.showcase.for_user(user),
		}

	def dm_partners(self, user: str) -> dict[str, dict]:
		"""DM channel to the other person's profile. Bots, disabled users and notes to self are skipped."""
		partners = {}
		for name in self.memberships[user]:
			facts = self.channels.get(name)
			if facts.is_direct_message and not facts.is_self_message:
				partner = self._partner(user, facts)
				if partner:
					partners[name] = partner
		return partners

	def _partner(self, user: str, dm: dict) -> dict | None:
		other = dm.dm_user_2 if dm.dm_user_1 == user else dm.dm_user_1
		profile = self.people.get(other)
		if not profile or not profile.enabled or profile.type == "Bot":
			return None
		return {
			"user": profile.name,
			"full_name": profile.full_name,
			"first_name": profile.first_name,
			"image": profile.user_image,
			"last_activity": dm.last_message_timestamp,
		}


def _workspaces(users: list[str]) -> dict[str, set[str]]:
	"""The workspaces each user belongs to."""
	rows = frappe.get_all(
		"Raven Workspace Member", {"user": ("in", users)}, ["user", "workspace"], as_list=True
	)
	workspaces = defaultdict(set)
	for user, workspace in rows:
		workspaces[user].add(workspace)
	return workspaces

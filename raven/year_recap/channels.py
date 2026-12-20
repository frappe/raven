import frappe
from frappe.query_builder import DocType

FACTS = (
	"name",
	"channel_name",
	"type",
	"workspace",
	"is_direct_message",
	"is_self_message",
	"is_thread",
	"dm_user_1",
	"dm_user_2",
	"last_message_timestamp",
)


def facts_query():
	"""The query for channel facts, and its channel table to filter or join on."""
	channel = DocType("Raven Channel")
	root = DocType("Raven Message", alias="root")
	query = (
		frappe.qb.from_(channel)
		.left_join(root)
		# A thread is named after its first message. That message's channel is the thread's parent.
		.on((channel.is_thread == 1) & (root.name == channel.name))
		.select(*[channel[fact] for fact in FACTS], root.channel_id.as_("parent"))
	)
	return query, channel


class ChannelDirectory:
	"""Facts about channels. Each channel is fetched once and kept for the whole batch."""

	def __init__(self):
		self.facts: dict[str, dict | None] = {}
		workspaces = frappe.get_all("Raven Workspace", fields=["name", "type"], as_list=True)
		self.workspace_types = dict(workspaces)

	def add(self, rows: list[dict]) -> None:
		self.facts.update({row.name: row for row in rows})

	def load(self, names) -> None:
		"""Fetches the channels that are not known yet, and the channels their threads belong to."""
		threads = self._fetch(names)
		self._fetch(row.parent for row in threads)

	def _fetch(self, names) -> list[dict]:
		missing = {name for name in names if name and name not in self.facts}
		if not missing:
			return []
		query, channel = facts_query()
		rows = query.where(channel.name.isin(list(missing))).run(as_dict=True)
		# A deleted channel is remembered as None, so it is not asked for again.
		self.facts.update(dict.fromkeys(missing))
		self.add(rows)
		return rows

	def get(self, name: str | None) -> dict | None:
		if name and name not in self.facts:
			self.load([name])
		return self.facts.get(name)

	def parent_of(self, name: str) -> str | None:
		"""The channel itself, or for a thread the channel it belongs to. None when that is gone."""
		facts = self.get(name)
		if not facts:
			return None
		return facts.parent if facts.is_thread else name

	def is_private(self, facts: dict) -> bool:
		"""Whether the channel or its workspace is private."""
		return "Private" in (facts.type, self.workspace_types.get(facts.workspace))

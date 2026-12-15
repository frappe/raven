import frappe


def thread_parents(names: list[str]) -> dict[str, str | None]:
	"""Thread channel name to its parent message's channel (None when the parent is gone)."""
	threads = frappe.get_all("Raven Channel", {"name": ("in", names), "is_thread": 1}, pluck="name")
	if not threads:
		return {}
	parents = dict(
		frappe.get_all(
			"Raven Message",
			{"name": ("in", threads)},
			["name", "channel_id"],
			as_list=True,
		)
	)
	return {thread: parents.get(thread) for thread in threads}


def readable_channels(names: list[str], user: str) -> set[str]:
	"""The channels among names the user can read in Raven; a thread is read through its parent's channel."""
	if not names:
		return set()
	parents = thread_parents(names)
	return {
		name
		for name in names
		if (target := parents.get(name, name))
		and frappe.get_cached_doc("Raven Channel", target).has_permission("read", user=user)
	}

import frappe
from frappe.query_builder import DocType
from frappe.query_builder.functions import Count
from frappe.utils import get_datetime, now_datetime

from raven.year_recap.window import human_messages, is_stale, recap_today, recap_year, year_bounds

QUALIFY_THRESHOLD = 1000
THREAD_LIMIT = 10
PARTICIPANT_LIMIT = 3
TITLE_LENGTH = 120
CACHE_SECONDS = 86400
# Site stats outlive their one fresh day, so a stale value can be served while the next is built.
SITE_CACHE_SECONDS = 2 * CACHE_SECONDS


def cache_key(year: int) -> str:
	return f"raven:year_recap:site:{year}"


def build_site_stats(year: int) -> dict:
	"""Site-wide recap numbers for a calendar year."""
	window = year_bounds(year)
	total = count_messages(window)
	return {
		"total_messages": total,
		"qualifies": total >= QUALIFY_THRESHOLD,
		"threads": busiest_threads(window),
	}


def count_cache_key(year: int) -> str:
	return f"raven:year_recap:count:{year}"


def has_enough_messages(year: int) -> bool:
	"""Whether the year has QUALIFY_THRESHOLD human messages, cached for a day."""
	cached = frappe.cache.get_value(count_cache_key(year))
	if cached is not None:
		return bool(cached)
	enough = _threshold_row_exists(year_bounds(year))
	frappe.cache.set_value(count_cache_key(year), int(enough), expires_in_sec=CACHE_SECONDS)
	return enough


def _threshold_row_exists(window) -> bool:
	message = DocType("Raven Message")
	query = (
		frappe.qb.from_(message)
		.select(message.name)
		.orderby(message.creation)
		.limit(1)
		.offset(QUALIFY_THRESHOLD - 1)
	)
	return bool(human_messages(query, message, window).run())


def get_site_stats(year: int) -> dict | None:
	"""Cached site stats, or None before the first build. A background build is queued when missing or stale."""
	cached = frappe.cache.get_value(cache_key(year))
	if not _is_fresh(cached, year):
		enqueue_site_stats(year)
	return cached


def enqueue_site_stats(year: int) -> None:
	frappe.enqueue(
		"raven.year_recap.site_stats.refresh_site_stats",
		queue="long",
		job_id=f"raven_year_recap_site_{year}",
		deduplicate=True,
		year=year,
	)


def refresh_site_stats(year: int) -> None:
	"""Build the year's site stats and cache them."""
	started = now_datetime()
	stats = {**build_site_stats(year), "computed_on": started.isoformat()}
	frappe.cache.set_value(cache_key(year), stats, expires_in_sec=SITE_CACHE_SECONDS)


def warm_site_stats() -> None:
	"""Queue a site stats build on each day of the recap window."""
	year = recap_year(recap_today())
	if year is not None:
		enqueue_site_stats(year)


# Scheduled Job Type is keyed by method path, so each cron entry needs its own path.
warm_december = warm_site_stats
warm_january = warm_site_stats


def _is_fresh(cached: dict | None, year: int) -> bool:
	return bool(cached) and not is_stale(get_datetime(cached["computed_on"]), year, now_datetime())


def count_messages(window) -> int:
	"""Human messages in the window across every channel."""
	message = DocType("Raven Message")
	query = frappe.qb.from_(message).select(Count(message.name))
	return human_messages(query, message, window).run()[0][0]


def busiest_threads(window) -> list[dict]:
	"""Most replied-to threads in public channels of public workspaces."""
	rows = _busiest_threads_query(window).run()
	return [_thread_row(name, replies, window) for name, replies in rows]


def _busiest_threads_query(window):
	thread = DocType("Raven Channel", alias="thread")
	root = DocType("Raven Message", alias="root")
	parent = DocType("Raven Channel", alias="parent")
	workspace = DocType("Raven Workspace")
	reply = DocType("Raven Message")
	count = Count(reply.name)
	query = (
		frappe.qb.from_(thread)
		.join(workspace)
		.on((workspace.name == thread.workspace) & (workspace.type == "Public"))
		.join(root)
		.on(root.name == thread.name)
		.join(parent)
		.on(
			(parent.name == root.channel_id)
			& (parent.is_direct_message == 0)
			& parent.type.isin(["Public", "Open"])
		)
		.join(reply)
		.on(reply.channel_id == thread.name)
		.select(thread.name, count)
		.where((thread.is_thread == 1) & (thread.is_dm_thread == 0))
		.groupby(thread.name)
		.orderby(count, order=frappe.qb.desc)
		.orderby(thread.name)
		.limit(THREAD_LIMIT)
	)
	return human_messages(query, reply, window)


def _thread_row(thread: str, replies: int, window) -> dict:
	root = frappe.get_doc("Raven Message", thread)
	return {
		"thread": thread,
		"title": (root.get_notification_message_content() or "")[:TITLE_LENGTH],
		"channel_name": frappe.get_cached_value("Raven Channel", root.channel_id, "channel_name"),
		"replies": replies,
		"participants": _participants(thread, window),
	}


def _participants(thread: str, window) -> list[dict]:
	"""The thread's most active repliers, most replies first."""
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
	owners = [owner for (owner,) in human_messages(query, message, window).run()]
	profiles = {
		profile.name: profile
		for profile in frappe.get_all(
			"Raven User", {"name": ("in", owners)}, ["name", "full_name", "user_image"]
		)
	}
	return [
		{"user": owner, "full_name": profiles[owner].full_name, "image": profiles[owner].user_image}
		for owner in owners
		if owner in profiles
	]

from datetime import datetime
from itertools import islice
from zoneinfo import ZoneInfo

import frappe
from frappe.utils import get_system_timezone, now_datetime

from raven.utils import is_workspace_member
from raven.year_recap.site_stats import get_site_stats, has_enough_messages
from raven.year_recap.user_stats import build_user_stats
from raven.year_recap.window import OPENING_DAY, is_stale, recap_today, recap_year

SHOWN_THREADS = 3


# POST: a GET request rolls back the row this writes.
@frappe.whitelist(methods=["POST"])
def get_year_recap() -> dict:
	"""The session user's year in review, or unavailable outside the recap window."""
	frappe.only_for("Raven User")
	year = recap_year(recap_today())
	if year is None:
		return {"available": False}
	site = get_site_stats(year)
	if site is None:
		return {"available": True, "pending": True, "year": year}
	user_stats = _user_stats(year) if site["qualifies"] else {}
	return {
		"available": True,
		"year": year,
		"qualifies": site["qualifies"],
		"total_messages": site["total_messages"],
		"threads": _member_threads(site["threads"]),
		**user_stats,
	}


@frappe.whitelist(methods=["POST"])
def mark_year_recap_viewed() -> None:
	"""Records that the session user opened their recap, so the banner stops on every device."""
	frappe.only_for("Raven User")
	year = recap_year(recap_today())
	if not year:
		return
	name = frappe.db.get_value(
		"Raven Year Recap", {"year": year, "user": frappe.session.user, "viewed": 0}
	)
	if name:
		doc = frappe.get_doc("Raven Year Recap", name)
		doc.viewed = 1
		doc.save()


@frappe.whitelist(methods=["GET"])
def will_have_recap() -> dict:
	"""Whether this site will get a recap this year, for scheduling the opening-day notification."""
	frappe.only_for("Raven User")
	year = recap_today().year
	viewed = frappe.db.exists(
		"Raven Year Recap", {"year": year, "user": frappe.session.user, "viewed": 1}
	)
	return {
		"year": year,
		"qualifies": has_enough_messages(year),
		"viewed": bool(viewed),
		"opens_at": _opens_at(year),
	}


def _opens_at(year: int) -> str:
	"""Midnight of the opening day in the site's time zone, ISO 8601 with UTC offset."""
	return datetime(year, 12, OPENING_DAY, tzinfo=ZoneInfo(get_system_timezone())).isoformat()


def _member_threads(threads: list[dict]) -> list[dict]:
	public = (thread for thread in threads if _is_public_thread(thread))
	return list(islice(public, SHOWN_THREADS))


def _is_public_thread(thread: dict) -> bool:
	"""Re-checks privacy at read time, since site stats are cached."""
	channel_id = frappe.db.get_value("Raven Message", thread["thread"], "channel_id")
	channel = channel_id and frappe.get_cached_value(
		"Raven Channel", channel_id, ["type", "is_direct_message", "workspace"], as_dict=True
	)
	if not channel or channel.is_direct_message or channel.type not in ("Public", "Open"):
		return False
	public = frappe.get_cached_value("Raven Workspace", channel.workspace, "type") == "Public"
	return public and is_workspace_member(channel.workspace)


def _user_stats(year: int) -> dict:
	"""The user's stored recap, recomputed when missing or stale."""
	filters = {"year": year, "user": frappe.session.user}
	row = frappe.db.get_value(
		"Raven Year Recap", filters, ["name", "data", "computed_on", "viewed"], as_dict=True
	)
	if row and not is_stale(row.computed_on, year, now_datetime()):
		return {**frappe.parse_json(row.data), "viewed": bool(row.viewed)}
	started = now_datetime()
	stats = build_user_stats(frappe.session.user, year)
	_store(row, filters, stats, started)
	return {**stats, "viewed": bool(row and row.viewed)}


def _store(row, filters: dict, stats: dict, started) -> None:
	if row:
		doc = frappe.get_doc("Raven Year Recap", row.name)
	else:
		doc = frappe.get_doc({"doctype": "Raven Year Recap", **filters})
	doc.data = frappe.as_json(stats)
	doc.computed_on = started
	try:
		doc.save()
	except (frappe.UniqueValidationError, frappe.TimestampMismatchError):
		# A concurrent request already stored equivalent stats.
		pass

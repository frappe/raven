import frappe
from frappe.utils import now_datetime

from raven.year_recap.site_stats import get_site_stats, has_enough_ravens
from raven.year_recap.updates import whats_new
from raven.year_recap.user_stats import build_user_stats
from raven.year_recap.window import is_stale, recap_today, recap_year

THREAD_LIMIT = 3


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
		"total_ravens": site["total_ravens"],
		"threads": _member_threads(site["threads"]),
		"whats_new": whats_new(year),
		**user_stats,
	}


@frappe.whitelist(methods=["GET"])
def will_have_recap() -> dict:
	"""Whether this site will get a recap this year, for scheduling the Dec 25 notification."""
	frappe.only_for("Raven User")
	year = recap_today().year
	return {"year": year, "qualifies": has_enough_ravens(year)}


def _member_threads(threads: list[dict]) -> list[dict]:
	workspaces = set(
		frappe.get_all("Raven Workspace Member", {"user": frappe.session.user}, pluck="workspace")
	)
	return [thread for thread in threads if thread["workspace"] in workspaces][:THREAD_LIMIT]


def _user_stats(year: int) -> dict:
	"""The user's stored recap, recomputed when missing or stale."""
	filters = {"year": year, "user": frappe.session.user}
	row = frappe.db.get_value(
		"Raven Year Recap",
		{**filters, "owner": frappe.session.user},
		["name", "data", "computed_on"],
		as_dict=True,
	)
	if row and not is_stale(row.computed_on, year, now_datetime()):
		return frappe.parse_json(row.data)
	stats = build_user_stats(frappe.session.user, year)
	_store(row, filters, stats)
	return stats


def _store(row, filters: dict, stats: dict) -> None:
	if row:
		doc = frappe.get_doc("Raven Year Recap", row.name)
	else:
		doc = frappe.get_doc({"doctype": "Raven Year Recap", **filters})
	doc.data = frappe.as_json(stats)
	doc.computed_on = now_datetime()
	doc.save()

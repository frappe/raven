from datetime import datetime
from zoneinfo import ZoneInfo

import frappe
from frappe import _
from frappe.utils import get_system_timezone

from raven.year_recap.site_stats import get_site_stats, has_enough_messages
from raven.year_recap.telemetry import capture_recap_event
from raven.year_recap.window import OPENING_DAY, recap_is_shown, recap_today, recap_year

# Where the recap is being used: the phone layout or the desktop one.
DEVICES = ("web", "mobile")
# The steps of the recap the web app reports for usage telemetry.
CLIENT_EVENTS = ("opened", "finished", "shared", "downloaded")
RECAP_FIELDS = ["data", "viewed", "dismissed_on_web", "dismissed_on_mobile"]


@frappe.whitelist(methods=["POST"])
def get_year_recap() -> dict:
	"""The session user's stored year in review. It only reads: the nightly job builds the recap."""
	frappe.only_for("Raven User")
	year = recap_year(recap_today())
	if year is None:
		return {"available": False}
	filters = {"year": year, "user": frappe.session.user}
	row = frappe.db.get_value("Raven Year Recap", filters, RECAP_FIELDS, as_dict=True)
	return _recap(year, row) if row else _without_recap(year)


def _recap(year: int, row) -> dict:
	"""The recap as it was built. What the user could read was decided then."""
	data = frappe.parse_json(row.data)
	return {
		"available": True,
		"year": year,
		"qualifies": True,
		**data,
		"viewed": bool(row.viewed),
		"dismissed": {device: bool(row[f"dismissed_on_{device}"]) for device in DEVICES},
	}


def _without_recap(year: int) -> dict:
	"""A site under the threshold gets the quiet page. Otherwise the recap is not built yet."""
	site = get_site_stats(year)
	if not site or site["qualifies"]:
		return {"available": False}
	return {
		"available": True,
		"year": year,
		"qualifies": False,
		"total_messages": site["total_messages"],
		"threads": [],
	}


@frappe.whitelist(methods=["POST"])
def mark_year_recap_viewed(device: str = "web") -> None:
	"""Records that the session user reached the end of their recap, so the banner stops on every device."""
	frappe.only_for("Raven User")
	year = _year_for(device)
	if year and _flag_my_recap(year, "viewed"):
		capture_recap_event("viewed", year, device=device)


@frappe.whitelist(methods=["POST"])
def dismiss_year_recap(device: str) -> None:
	"""Hides the session user's recap banner on the web or on mobile; the other keeps its own."""
	frappe.only_for("Raven User")
	year = _year_for(device)
	if year and _flag_my_recap(year, f"dismissed_on_{device}"):
		capture_recap_event("dismissed", year, device=device)


@frappe.whitelist(methods=["POST"])
def record_year_recap_event(event: str, device: str = "web") -> None:
	"""One step of the recap from the web app, for usage telemetry."""
	frappe.only_for("Raven User")
	if event not in CLIENT_EVENTS:
		frappe.throw(_("Unknown recap event: {0}").format(event))
	year = _year_for(device)
	if year:
		capture_recap_event(event, year, device=device)


def _year_for(device: str) -> int | None:
	"""The year being recapped today, after checking the device is one we know."""
	if device not in DEVICES:
		frappe.throw(_("Unknown recap device: {0}").format(device))
	return recap_year(recap_today())


def _flag_my_recap(year: int, field: str) -> bool:
	"""Sets a check on the session user's recap. False when it was already set or there is no recap."""
	filters = {"year": year, "user": frappe.session.user, field: 0}
	name = frappe.db.get_value("Raven Year Recap", filters)
	if not name:
		return False
	doc = frappe.get_doc("Raven Year Recap", name)
	doc.set(field, 1)
	doc.save()
	return True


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
		# A site with the recap turned off gets no opening-day notification.
		"qualifies": recap_is_shown() and has_enough_messages(year),
		"viewed": bool(viewed),
		"opens_at": _opens_at(year),
	}


def _opens_at(year: int) -> str:
	"""Midnight of the opening day in the site's time zone, ISO 8601 with UTC offset."""
	return datetime(year, 12, OPENING_DAY, tzinfo=ZoneInfo(get_system_timezone())).isoformat()

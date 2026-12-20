from datetime import date, datetime

import frappe
from frappe.utils import getdate

# The December day the recap opens on.
OPENING_DAY = 21


def recap_year(today: date) -> int | None:
	"""The year to recap on this date: Dec 21 to Jan 5, else None."""
	if today.month == 12 and today.day >= OPENING_DAY:
		return today.year
	if today.month == 1 and today.day <= 5:
		return today.year - 1
	return None


def recap_is_shown() -> bool:
	"""The site's switch. Off hides the recap from users and stops the nightly build."""
	return bool(frappe.get_cached_doc("Raven Settings").get("show_year_recap"))


def year_bounds(year: int) -> tuple[datetime, datetime]:
	"""First and last instant of the year."""
	return datetime(year, 1, 1, 0, 0, 0), datetime(year, 12, 31, 23, 59, 59, 999999)


def recap_today() -> date:
	"""Today, or the developer-mode override used to test outside the window."""
	if frappe.conf.developer_mode and frappe.conf.year_recap_today:
		return getdate(frappe.conf.year_recap_today)
	return getdate()


def human_messages(query, message, window):
	"""Limit a Raven Message query to real, non-bot messages in the window."""
	return query.where(
		(message.creation >= window[0])
		& (message.creation <= window[1])
		& (message.is_bot_message == 0)
		& (message.message_type != "System")
	)

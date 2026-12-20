from contextlib import suppress

from frappe.utils.telemetry import capture


def capture_recap_event(event: str, year: int, **properties) -> None:
	"""Sends a usage event when the site has telemetry on. It must never fail its caller."""
	with suppress(Exception):
		capture(f"year_recap_{event}", "raven", properties={"year": year, **properties})

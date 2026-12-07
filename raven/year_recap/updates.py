from frappe import _


def whats_new(year: int) -> list[dict]:
	"""Translated highlights shipped in a year."""
	updates = {
		2026: [
			(_("Scheduled messages"), _("Write it tonight, send it at nine")),
			(_("Reminders"), _("Ravens that come back when you need them")),
			(_("Link previews"), _("See the page before you open it")),
			(_("Forward messages"), _("Pass a raven along to another channel")),
		]
	}
	return [{"title": title, "note": note} for title, note in updates.get(year, [])]

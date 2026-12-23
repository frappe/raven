import frappe
from frappe.utils import create_batch, now_datetime
from frappe.utils.user import get_users_with_role

from raven.year_recap.batch import SharedData
from raven.year_recap.site_stats import refresh_site_stats
from raven.year_recap.telemetry import capture_recap_event
from raven.year_recap.user_stats import build_user_stats
from raven.year_recap.window import recap_is_shown, recap_today, recap_year

BATCH_SIZE = 100


def queue_build() -> None:
	"""Runs at 2 AM on each day of the recap window, unless the site has the recap turned off."""
	year = recap_year(recap_today())
	if year is None or not recap_is_shown():
		return
	frappe.enqueue(
		"raven.year_recap.build.build_recaps",
		queue="long",
		job_id=f"raven_year_recap_{year}",
		deduplicate=True,
		year=year,
	)


# Scheduled Job Type is keyed by method path, so each cron entry needs its own path.
build_in_december = queue_build
build_in_january = queue_build


def build_recaps(year: int) -> None:
	"""Queues a recap for every user who has none yet. Once everyone has one, a run does nothing more."""
	users = users_without_recap(year)
	if not users:
		return
	site = refresh_site_stats(year)
	if not site["qualifies"]:
		return
	for batch in create_batch(users, BATCH_SIZE):
		frappe.enqueue(
			"raven.year_recap.build.build_user_recaps",
			queue="long",
			year=year,
			users=batch,
			site=site,
		)


def users_without_recap(year: int) -> list[str]:
	"""Enabled people (not bots) who can use Raven and have no recap stored for the year."""
	built = frappe.get_all("Raven Year Recap", {"year": year}, pluck="user")
	filters = {"type": "User", "enabled": 1, "user": ("not in", built)}
	users = frappe.get_all("Raven User", filters, pluck="user")
	# Without the role a recap cannot be stored, and the job would try the user again every night.
	allowed = set(get_users_with_role("Raven User")) if users else set()
	return [user for user in users if user in allowed]


def build_user_recaps(year: int, users: list[str], site: dict) -> None:
	"""Stores each user's recap as that user, so the row is their own. `site` holds the site-wide stats."""
	# Everything the batch has in common is fetched here, once.
	shared = SharedData(year, users)
	for user in users:
		try:
			# A background job has no browser session, so switching user is safe here.
			frappe.set_user(user)  # nosemgrep: frappe-semgrep-rules.rules.security.frappe-setuser
			store_recap(shared, site)
		except Exception:
			# One user's failure must not cost the rest of the batch theirs.
			frappe.log_error(title=f"Year recap failed for {user}")
		finally:
			# nosemgrep: frappe-semgrep-rules.rules.security.frappe-setuser
			frappe.set_user("Administrator")


def store_recap(shared: SharedData, site: dict) -> None:
	"""Builds the session user's recap and stores it. A recap is built once."""
	user = frappe.session.user
	year = shared.year
	data = recap_data(user, shared, site)
	recap = {"doctype": "Raven Year Recap", "year": year, "user": user}
	doc = frappe.get_doc({**recap, "data": frappe.as_json(data), "computed_on": now_datetime()})
	# No role can write the data field. The server computes it, so it is let through here.
	doc.flags.ignore_permlevel_for_fields = ["data"]
	try:
		doc.insert()
	except (frappe.UniqueValidationError, frappe.PermissionError):
		# Already stored by another run, or the user can no longer use Raven.
		return
	capture_recap_event("ready", year)


def recap_data(user: str, shared: SharedData, site: dict) -> dict:
	"""Everything the user's recap shows. `site` holds the site-wide stats."""
	return {
		**build_user_stats(user, shared.year, shared),
		**shared.team_picks(user),
		"total_messages": site["total_messages"],
		"top_senders": site["top_senders"],
	}

import hashlib
import hmac
from urllib.parse import urlsplit

import frappe
from frappe.utils import cint
from frappe.utils.password import get_encryption_key
from frappe.utils.safe_exec import is_safe_exec_enabled

from raven.api.contact import phone_region
from raven.api.setup import asks_for_usage_data, is_setup_admin
from raven.frappe_cloud_push import (
	is_on_frappe_cloud_push,
	is_push_setup_pending,
	queue_push_setup,
)


def boot_session(bootinfo):

	raven_settings = frappe.get_single("Raven Settings")

	# Shared contacts show local numbers with this country's code, as the server stores them.
	bootinfo.raven_phone_region = phone_region()

	# Scheduled messages run as Server Scripts. The settings panel warns when those are off.
	bootinfo.server_script_enabled = is_safe_exec_enabled()

	# Off hides the year recap's banner and links. The recap page itself still opens, for testing.
	bootinfo.raven_show_year_recap = 1 if raven_settings.get("show_year_recap") else 0

	# Off hides calls in the apps.
	bootinfo.raven_calls_enabled = 1 if raven_settings.get("enable_calls") else 0

	# Opens the first-admin setup flow in the web app.
	bootinfo.raven_setup_pending = 1 if not raven_settings.setup_completed and is_setup_admin() else 0
	bootinfo.raven_setup_asks_for_usage_data = (
		1 if bootinfo.raven_setup_pending and asks_for_usage_data() else 0
	)

	if raven_settings.frappe_meet_hosted_urls:
		bootinfo.frappe_meet_hosted_urls = raven_settings.frappe_meet_hosted_urls

	# Domain-wide blocklist rows only: the client needs them to suppress
	# provider EMBEDS (a YouTube facade renders without asking the
	# server). Exact-URL rows are enforced purely server-side — cards
	# only render when get_previews returns data.
	blocked_domains = []
	for blocked in raven_settings.blocked_links or []:
		entry = (blocked.link or "").strip()
		if not entry or blocked.match_exact:
			continue
		hostname = urlsplit(entry if "://" in entry else f"https://{entry}").hostname
		if hostname:
			blocked_domains.append(hostname.lower())
	if blocked_domains:
		bootinfo.link_preview_blocked_domains = blocked_domains

	document_link_override = frappe.get_hooks("raven_document_link_override")

	if (
		frappe.session.user
		and frappe.session.user != "Guest"
		and frappe.db.exists("Raven User", frappe.session.user)
	):
		(
			chat_style,
			time_format,
			hide_read_receipts,
			quiet_hours_nudge,
			open_channel_automatically,
			open_direct_message_automatically,
			onboarded,
		) = frappe.db.get_value(
			"Raven User",
			frappe.session.user,
			[
				"chat_style",
				"time_format",
				"hide_read_receipts",
				"quiet_hours_nudge",
				"open_channel_automatically",
				"open_direct_message_automatically",
				"onboarded",
			],
		)
		if raven_settings.klipy_api_key:
			# KLIPY expects every client to hold the key; it is not a secret.
			bootinfo.klipy_api_key = raven_settings.klipy_api_key
			bootinfo.raven_klipy_customer_id = klipy_customer_id(frappe.session.user)
	else:
		chat_style = "Simple"
		time_format = "12-hour"
		hide_read_receipts = 0
		quiet_hours_nudge = "Nudge"
		open_channel_automatically = 1
		open_direct_message_automatically = 1
		# No Raven User: nothing to set up in the web app.
		onboarded = 1

	if document_link_override and len(document_link_override) > 0:
		bootinfo.raven_document_link_override = True

	bootinfo.chat_style = chat_style if chat_style else "Simple"
	bootinfo.raven_time_format = time_format if time_format else "12-hour"
	bootinfo.raven_hide_read_receipts = 1 if hide_read_receipts else 0
	bootinfo.raven_quiet_hours_nudge = quiet_hours_nudge if quiet_hours_nudge else "Nudge"
	bootinfo.raven_open_channel_automatically = 1 if open_channel_automatically else 0
	bootinfo.raven_open_direct_message_automatically = 1 if open_direct_message_automatically else 0
	bootinfo.raven_onboarded = 1 if onboarded else 0
	# For "Change password"; System Settings is already cached for the request.
	bootinfo.raven_logout_on_password_reset = cint(
		frappe.get_system_settings("logout_on_password_reset")
	)
	bootinfo.raven_password_login = (
		0 if cint(frappe.get_system_settings("disable_user_pass_login")) else 1
	)

	# Quiet hours: outside these working hours the composer nudges toward (or
	# defaults to, per the user's preference above) silent sends. Only shipped
	# when the org enabled and configured them — no boot key = feature off.
	# Times are evaluated against the SITE's timezone (already in standard
	# boot as time_zone.system), so every client measures the same org clock
	# regardless of device timezone.
	if (
		raven_settings.enable_quiet_hours
		and raven_settings.working_hours_start
		and raven_settings.working_hours_end
	):
		bootinfo.quiet_hours = {
			# Time fields read back as timedelta — str() gives "HH:MM:SS".
			"working_hours_start": str(raven_settings.working_hours_start),
			"working_hours_end": str(raven_settings.working_hours_end),
		}

	# On Frappe Cloud, retries a failed push setup and registers a renamed site again.
	if is_push_setup_pending(raven_settings):
		queue_push_setup()
	bootinfo.raven_cloud_push_setup_pending = is_on_frappe_cloud_push(raven_settings) and (
		not raven_settings.config or not raven_settings.vapid_public_key
	)

	bootinfo.push_notification_service = (
		raven_settings.push_notification_service
		if raven_settings.push_notification_service
		else "Frappe Cloud"
	)

	if raven_settings.push_notification_service == "Raven":
		bootinfo.vapid_public_key = raven_settings.vapid_public_key
		bootinfo.firebase_client_config = raven_settings.config


def klipy_customer_id(user: str) -> str:
	"""KLIPY's per-user id: stable for the user, never their email."""
	return hmac.new(get_encryption_key().encode(), user.encode(), hashlib.sha256).hexdigest()

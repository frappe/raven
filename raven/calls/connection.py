import re

import frappe
from frappe import _

from raven.calls.access import get_joinable_channel
from raven.calls.flock import FlockError, room_id, subject_id
from raven.calls.settings import CallSettings
from raven.raven_channel_management.doctype.raven_call.raven_call import RavenCall, start_call

# Flock's answers when the session is over.
ENDED_CODES = ("session_ended", "scope_mismatch", "session_required", "room_ended")


class CallConnection:
	"""Gets the session user's browser tab (its endpoint) into a call."""

	def __init__(self, endpoint: str):
		if not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", endpoint):
			frappe.throw(_("Invalid endpoint"))
		self.endpoint = endpoint
		self.settings = CallSettings()

	def join(self, channel_id: str) -> dict:
		channel = get_joinable_channel(channel_id)
		room = room_id(channel)
		try:
			session = self.settings.client.ensure_session(room)
			self.validate_project(session)
			grant = self.create_grant(room, session["session"], session["incarnation"])
		except FlockError as error:
			throw_flock_error(error)
		# Saved after the requests, so no database lock is held during them.
		start_call(session["session"], channel.name, room, session["incarnation"])
		return self.as_response(session["session"], channel.name, grant)

	def renew(self, call: RavenCall) -> dict:
		get_joinable_channel(call.channel_id)
		if call.status == "Ended":
			throw_call_ended()
		try:
			grant = self.create_grant(call.room, call.name, call.incarnation)
		except FlockError as error:
			throw_flock_error(error)
		return self.as_response(call.name, call.channel_id, grant)

	def validate_project(self, session: dict) -> None:
		"""With the wrong project, Raven would refuse every event about this call."""
		if session.get("project") != self.settings.project:
			raise FlockError("project_mismatch")

	def create_grant(self, room: str, session: str, incarnation: int) -> dict:
		user = frappe.session.user
		return self.settings.client.create_grant(
			room,
			subject_id(user),
			self.endpoint,
			session,
			incarnation,
			display_name=frappe.get_cached_value("Raven User", user, "full_name"),
		)

	def as_response(self, call: str, channel_id: str, grant: dict) -> dict:
		# The browser SDK needs the grant exactly as Flock made it.
		return {"call": call, "channel_id": channel_id, "grant": grant}


class CallEndedError(frappe.ValidationError):
	"""Tells the web app to stop renewing, unlike an error that may pass."""

	http_status_code = 410


def throw_call_ended() -> None:
	frappe.throw(_("This call has ended."), CallEndedError, title=_("Call Ended"))


def throw_flock_error(error: FlockError) -> None:
	if error.code in ENDED_CODES:
		throw_call_ended()
	if error.code == "session_ending":
		frappe.throw(_("The last call is still closing. Try again in a moment."))
	# Deferred, because the request is rolled back.
	frappe.log_error("Flock request failed", str(error), defer_insert=True)
	frappe.throw(_("Could not connect to the call. Please try again."), title=_("Call Failed"))

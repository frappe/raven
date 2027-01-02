import hashlib
import hmac
import json
import re
import time
from datetime import datetime
from functools import cached_property

import frappe
from frappe import _
from frappe.utils import convert_utc_to_system_timezone, now_datetime

from raven.calls.flock import subject_id
from raven.calls.settings import CallSettings
from raven.raven_channel_management.doctype.raven_call.raven_call import RavenCall
from raven.utils import get_channel_members

# The window Flock documents.
MAX_AGE_SECONDS = 300


class FlockWebhook:
	"""One signed event from Flock. Flock can send the same event more than once."""

	def __init__(self, body: bytes, timestamp: str | None, signature: str | None):
		self.body = body
		self.timestamp = timestamp or ""
		self.signature = signature or ""
		self.settings = CallSettings()

	def process(self) -> None:
		if not (self.is_recent() and self.is_signed() and self.is_for_this_project()):
			frappe.throw(_("Invalid webhook"), frappe.PermissionError)
		handler = self.handlers.get(self.event.get("type"))
		call = self.get_locked_call() if handler else None
		if call and call.status == "Live":
			handler(call)

	def is_recent(self) -> bool:
		return (
			re.fullmatch(r"[0-9]{1,12}", self.timestamp) is not None
			and abs(time.time() - int(self.timestamp)) <= MAX_AGE_SECONDS
		)

	def is_signed(self) -> bool:
		secret = self.settings.webhook_secret
		if not secret:
			return False
		signed = self.timestamp.encode() + b"." + self.body
		expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
		return hmac.compare_digest(expected.encode(), self.signature.encode())

	def is_for_this_project(self) -> bool:
		return self.event.get("project") == self.settings.project

	@cached_property
	def event(self) -> dict:
		"""Read only once the signature is checked."""
		return json.loads(self.body)

	@property
	def handlers(self) -> dict:
		return {
			"participant_joined": self.participant_joined,
			"participant_left": self.participant_left,
			"room_ended": self.room_ended,
		}

	def get_locked_call(self) -> RavenCall | None:
		"""Locked, so a repeated event waits for the first one and then finds nothing to do."""
		session = self.event.get("session")
		if not session or not frappe.db.exists("Raven Call", session):
			return None
		return frappe.get_doc("Raven Call", session, for_update=True)

	def participant_joined(self, call: RavenCall) -> None:
		user = self.find_user(call.channel_id)
		if user:
			call.add_participant(self.event["connection"], user, self.happened_at)

	def participant_left(self, call: RavenCall) -> None:
		call.remove_participant(self.event["connection"], self.happened_at)

	def room_ended(self, call: RavenCall) -> None:
		call.end(self.happened_at)

	def find_user(self, channel_id: str) -> str | None:
		"""Flock knows users only by a hash, so look for the member with the same one."""
		subject = self.event.get("subject")
		return next(
			(user for user in get_channel_members(channel_id) if subject_id(user) == subject), None
		)

	@property
	def happened_at(self) -> datetime:
		"""Flock's own time for the event: a retry can arrive minutes later."""
		timestamp = self.event.get("timestamp")
		if not timestamp:
			return now_datetime()
		return convert_utc_to_system_timezone(datetime.fromisoformat(timestamp)).replace(tzinfo=None)

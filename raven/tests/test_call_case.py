import hashlib
import hmac
import json
import time
from contextlib import contextmanager
from unittest.mock import MagicMock, patch

import frappe
from frappe.tests import IntegrationTestCase

from raven.api.calls import flock_webhook
from raven.calls.flock import subject_id

OWNER = "test@example.com"
MEMBER = "test1@example.com"
# In the workspace, not in the channels.
READER = "test3@example.com"
OUTSIDER = "test2@example.com"

URL = "https://flock.example.com"
SECRET = "flock-backend-secret"
WEBHOOK_SECRET = "w" * 32
SESSION = "a" * 64
STARTED = "2027-01-01T10:00:00+00:00"


class FakeFlock:
	"""Stands in for requests.post and answers as Flock does."""

	def __init__(self):
		self.requests = []
		self.errors = {}
		self.project = "raven"
		self.grant = None
		self.session_status = "active"

	def post(self, url, json, headers, **options):
		path = url.removeprefix(URL)
		self.requests.append(frappe._dict(path=path, body=json, headers=headers, options=options))
		if path in self.errors:
			return self.respond(403, {"code": self.errors[path], "message": "refused"})
		return self.respond(200, self.answer(path, json))

	def answer(self, path, body):
		session = {
			"project": self.project,
			"room": body.get("room"),
			"session": SESSION,
			"incarnation": 1,
		}
		if path.startswith("/v1/sessions/"):
			return {**session, "status": self.session_status}
		if path == "/v1/webhooks":
			return {"configured": True, "key_id": "key"}
		self.grant = {
			**session,
			"token": frappe.generate_hash(),
			"protocol": 1,
			"signaling_url": "wss://flock.example.com/signal",
		}
		return self.grant

	def respond(self, status, body):
		return MagicMock(status_code=status, json=lambda: body)

	def paths(self):
		return [request.path for request in self.requests]


class CallTestCase(IntegrationTestCase):
	def setUp(self):
		for email in (OWNER, MEMBER, READER, OUTSIDER):
			frappe.get_doc("User", email).add_roles("Raven User")
		self.flock = FakeFlock()
		self.enterContext(patch("raven.calls.flock.requests.post", self.flock.post))
		self.save_settings(
			enable_calls=1,
			flock_url=f"{URL}/",
			flock_project="raven",
			flock_secret=SECRET,
			flock_webhook_secret=WEBHOOK_SECRET,
		)
		self.make_channels()
		self.flock.requests.clear()
		frappe.set_user(MEMBER)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.clear_cache()

	def save_settings(self, **values):
		settings = frappe.get_doc("Raven Settings")
		settings.update(values)
		return settings.save()

	def make_channels(self):
		frappe.set_user(OWNER)
		self.workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Calls Workspace", "type": "Private"}
		).insert()
		for user in (MEMBER, READER):
			frappe.get_doc(
				{"doctype": "Raven Workspace Member", "workspace": self.workspace.name, "user": user}
			).insert(ignore_permissions=True)
		self.public = self.make_channel("calls-public", "Public")
		self.private = self.make_channel("calls-private", "Private")

	def make_channel(self, name, type):
		channel = frappe.get_doc(
			{
				"doctype": "Raven Channel",
				"channel_name": name,
				"type": type,
				"workspace": self.workspace.name,
			}
		).insert()
		frappe.get_doc(
			{"doctype": "Raven Channel Member", "channel_id": channel.name, "user_id": MEMBER}
		).insert(ignore_permissions=True)
		return channel.name

	@contextmanager
	def as_user(self, user):
		previous = frappe.session.user
		frappe.set_user(user)
		try:
			yield
		finally:
			frappe.set_user(previous)

	def send_event(self, type, *, age=0, signature=None, secret=WEBHOOK_SECRET, **data):
		"""Flock's request for one event, as Guest. Set `signature` to replace the real one."""
		event = {"type": type, "project": "raven", "session": SESSION, "timestamp": STARTED, **data}
		body = json.dumps(event).encode()
		timestamp = str(int(time.time()) - age)
		real = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256).hexdigest()
		headers = {
			"x-flock-timestamp": timestamp,
			"x-flock-signature": real if signature is None else signature,
		}
		request = MagicMock(get_data=lambda: body)
		with (
			self.as_user("Guest"),
			patch.object(frappe.local, "request", request, create=True),
			patch("frappe.get_request_header", headers.get),
		):
			flock_webhook()

	def joined(self, user, connection, **data):
		self.send_event("participant_joined", subject=subject_id(user), connection=connection, **data)

	def left(self, connection, **data):
		self.send_event("participant_left", connection=connection, **data)

	def summaries(self, channel):
		messages = frappe.get_all(
			"Raven Message",
			filters={"channel_id": channel, "message_type": "System"},
			fields=["text", "json"],
		)
		payloads = [(message.text, frappe.parse_json(message.json)) for message in messages]
		return [(text, payload) for text, payload in payloads if payload["event"] == "call_ended"]

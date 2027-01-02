import hashlib
import hmac
import re
import uuid

import frappe
import requests
from frappe.utils import get_datetime
from frappe.utils.password import get_encryption_key

AUDIO_ACTIONS = ("publish_audio", "subscribe")
TIMEOUT_SECONDS = 5
MAX_DISPLAY_NAME = 120


class FlockError(Exception):
	"""Flock refused a request or could not be reached. Never holds the secret."""

	def __init__(self, code: str, status: int = 0):
		self.code = code
		self.status = status
		super().__init__(f"{code} (HTTP {status})" if status else code)


class FlockClient:
	"""The few Flock backend calls that Raven makes."""

	def __init__(self, url: str, secret: str):
		self.url = url
		self._secret = secret

	def ensure_session(self, room: str) -> dict:
		"""The room's live session. Flock starts one if there is none."""
		return self._post("/v1/sessions/ensure", {"room": room, "operation_id": str(uuid.uuid4())})

	def get_session(self, room: str) -> dict:
		"""The room's last session, which can be over."""
		return self._post("/v1/sessions/get", {"room": room})

	def create_grant(
		self,
		room: str,
		subject: str,
		endpoint: str,
		session: str,
		incarnation: int,
		display_name: str,
	) -> dict:
		"""A single-use pass into this session, for audio only."""
		return self._post(
			"/v1/grants",
			{
				"room": room,
				"subject": subject,
				"endpoint": endpoint,
				"session": session,
				"incarnation": incarnation,
				"actions": list(AUDIO_ACTIONS),
				"display_name": display_name[:MAX_DISPLAY_NAME],
			},
		)

	def configure_webhook(self, url: str, secret: str) -> None:
		if not self._post("/v1/webhooks", {"url": url, "secret": secret}).get("configured"):
			raise FlockError("webhook_not_configured")

	def _post(self, path: str, payload: dict) -> dict:
		try:
			response = requests.post(
				f"{self.url}{path}",
				json=payload,
				headers={"Authorization": f"Bearer {self._secret}"},
				timeout=TIMEOUT_SECONDS,
				allow_redirects=False,
			)
		except requests.RequestException:
			# "from None": error logs print the locals of chained frames, and requests holds the secret.
			raise FlockError("unreachable") from None
		return parse_response(response)


def parse_response(response: requests.Response) -> dict:
	try:
		body = response.json()
	except ValueError:
		body = None
	if response.status_code != 200:
		raise FlockError(error_code(body), response.status_code)
	if not isinstance(body, dict):
		raise FlockError("invalid_response", response.status_code)
	return body


def error_code(body: object) -> str:
	code = body.get("code") if isinstance(body, dict) else None
	return (
		code if isinstance(code, str) and re.fullmatch(r"[a-z0-9_]{1,80}", code) else "request_failed"
	)


def room_id(channel) -> str:
	"""A channel created again with the same name gets another room, so old members can't be in it."""
	return opaque_id("room", f"{channel.name}:{get_datetime(channel.creation)}")


def subject_id(user: str) -> str:
	return opaque_id("user", user)


def opaque_id(kind: str, value: str) -> str:
	"""A stable ID that tells Flock nothing about the channel or user, and differs on every site."""
	identity = f"{frappe.local.site}:{kind}:{value}"
	return hmac.new(get_encryption_key().encode(), identity.encode(), hashlib.sha256).hexdigest()

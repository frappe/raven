from urllib.parse import urlsplit

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import get_url

from raven.calls.flock import FlockClient, FlockError

WEBHOOK_PATH = "/api/method/raven.api.calls.flock_webhook"
SECRET_FIELDS = ("flock_secret", "flock_webhook_secret")


class CallSettings:
	"""The "Calls" tab of Raven Settings."""

	def __init__(self, document: Document | None = None):
		self.document = document or frappe.get_cached_doc("Raven Settings")

	@property
	def enabled(self) -> bool:
		return bool(self.document.get("enable_calls"))

	@property
	def project(self) -> str:
		return self.document.flock_project

	@property
	def webhook_secret(self) -> str | None:
		return self.document.get_password("flock_webhook_secret", raise_exception=False)

	@property
	def client(self) -> FlockClient:
		return FlockClient(self.document.flock_url, self.document.get_password("flock_secret"))

	def validate(self) -> None:
		if not self.enabled:
			return
		self.validate_connection()
		if not self.document.flock_webhook_secret:
			self.document.flock_webhook_secret = frappe.generate_hash(length=64)
		# Compared here: by on_update, the secrets are already masked.
		self.document.flags.flock_connection_changed = self.has_connection_changed()

	def validate_connection(self) -> None:
		for field in ("flock_url", "flock_project", "flock_secret"):
			self.document.set(field, (self.document.get(field) or "").strip())
			if not self.document.get(field):
				label = _(self.document.meta.get_label(field))
				frappe.throw(_("Please enter the {0} to turn on calls").format(label))

		self.document.flock_url = self.document.flock_url.rstrip("/")
		url = urlsplit(self.document.flock_url)
		if url.scheme not in ("http", "https") or not url.hostname or url.query or url.fragment:
			frappe.throw(_("The Flock URL must look like https://flock.example.com"))

	def has_connection_changed(self) -> bool:
		fields = ("enable_calls", "flock_url", "flock_project")
		return any(self.document.has_value_changed(field) for field in fields) or any(
			not self.document.is_dummy_password(self.document.get(field)) for field in SECRET_FIELDS
		)

	def register_webhook(self) -> None:
		"""Ask Flock to send call events to this site. The settings are not saved if it refuses."""
		if not self.document.flags.pop("flock_connection_changed", False):
			return
		try:
			self.client.configure_webhook(get_url(WEBHOOK_PATH), self.webhook_secret)
		except FlockError as error:
			frappe.throw(
				_("Flock did not accept these settings: {0}. Check the URL and the secret.").format(
					str(error)
				),
				title=_("Could Not Connect to Flock"),
			)

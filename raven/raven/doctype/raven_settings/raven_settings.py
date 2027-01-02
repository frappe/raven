# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document

from raven.calls.settings import CallSettings

# Boot carries these values to clients.
BOOT_FIELDS = ("klipy_api_key", "show_year_recap", "enable_calls")


class RavenSettings(Document):
	# begin: auto-generated types
	# This code is auto-generated. Do not modify anything in this block.

	from typing import TYPE_CHECKING

	if TYPE_CHECKING:
		from frappe.types import DF

		from raven.raven.doctype.raven_blocked_links.raven_blocked_links import RavenBlockedLinks
		from raven.raven_integrations.doctype.raven_hr_company_workspace.raven_hr_company_workspace import (
			RavenHRCompanyWorkspace,
		)

		auto_add_system_users: DF.Check
		auto_create_department_channel: DF.Check
		blocked_links: DF.Table[RavenBlockedLinks]
		company_workspace_mapping: DF.Table[RavenHRCompanyWorkspace]
		config: DF.SmallText | None
		department_channel_type: DF.Literal["Public", "Private"]
		enable_ai_integration: DF.Check
		enable_calls: DF.Check
		enable_google_apis: DF.Check
		enable_local_llm: DF.Check
		enable_openai_services: DF.Check
		enable_quiet_hours: DF.Check
		flock_project: DF.Data | None
		flock_secret: DF.Password | None
		flock_url: DF.Data | None
		flock_webhook_secret: DF.Password | None
		frappe_meet_hosted_urls: DF.SmallText | None
		google_processor_location: DF.Literal["us", "eu"]
		google_project_id: DF.Data | None
		google_service_account_json_key: DF.Password | None
		klipy_api_key: DF.Data | None
		local_llm_api_url: DF.Data | None
		local_llm_provider: DF.Literal["LM Studio", "Ollama", "LocalAI", "OpenAI Compatible"]
		oauth_client: DF.Link | None
		openai_api_key: DF.Password | None
		openai_compatible_api_key: DF.Password | None
		openai_organisation_id: DF.Data | None
		openai_project_id: DF.Data | None
		push_notification_api_key: DF.Data | None
		push_notification_api_secret: DF.Password | None
		push_notification_server_url: DF.Data | None
		push_notification_service: DF.Literal["Frappe Cloud", "Raven"]
		setup_completed: DF.Check
		show_if_a_user_is_on_leave: DF.Check
		show_year_recap: DF.Check
		use_website_favicon: DF.Check
		vapid_public_key: DF.Data | None
		working_hours_end: DF.Time | None
		working_hours_start: DF.Time | None
	# end: auto-generated types

	def on_update(self):
		# Boot is cached per user and carries these values; every copy is now stale.
		if any(self.has_value_changed(field) for field in BOOT_FIELDS):
			frappe.cache.delete_key("bootinfo")
		CallSettings(self).register_webhook()

	def validate(self):
		CallSettings(self).validate()

		if self.auto_create_department_channel:
			if not self.company_workspace_mapping:
				frappe.throw(_("Please map the companies to the workspace before enabling this feature."))

			for row in self.company_workspace_mapping:
				# Check if the company exists since it's a Data field
				if not frappe.db.exists("Company", row.company):
					frappe.throw(f"Company {row.company} does not exist.")

		# "Raven" is the field's DEFAULT, so an unconfigured site must still be able
		# to save settings. Only a partially filled config is an error.
		if self.push_notification_service == "Raven" and (
			self.push_notification_server_url
			or self.push_notification_api_key
			or self.push_notification_api_secret
		):
			if not self.push_notification_server_url:
				frappe.throw(_("Please enter the Push Notification Server URL"))
			if not self.push_notification_api_key:
				frappe.throw(_("Please enter the Push Notification API Key"))
			if not self.push_notification_api_secret:
				frappe.throw(_("Please enter the Push Notification API Secret"))
		if self.openai_organisation_id:
			self.openai_organisation_id = self.openai_organisation_id.strip()

		if self.openai_project_id:
			self.openai_project_id = self.openai_project_id.strip()

		if self.enable_google_apis:
			if not self.google_project_id:
				frappe.throw(_("Please enter the Google Project ID"))
			if not self.google_service_account_json_key:
				frappe.throw(_("Please add the Google Service Account JSON Key"))
			if not self.google_processor_location:
				frappe.throw(_("Please select the Google Processor Location"))

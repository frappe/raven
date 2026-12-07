# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json

import frappe
from frappe import _
from frappe.model.document import Document

from raven.api.reactions import calculate_message_reaction


class RavenMessageReaction(Document):
	# begin: auto-generated types
	# This code is auto-generated. Do not modify anything in this block.

	from typing import TYPE_CHECKING

	if TYPE_CHECKING:
		from frappe.types import DF

		channel_id: DF.Link | None
		is_custom: DF.Check
		message: DF.Link
		reaction: DF.Data
		reaction_escaped: DF.Data | None
	# end: auto-generated types

	def after_insert(self):
		# Update the count for the current reaction
		calculate_message_reaction(self.message, self.channel_id)
		message_owner = frappe.get_cached_value("Raven Message", self.message, "owner")
		if message_owner and message_owner != frappe.session.user:
			# A NEW unread reaction — the owner's client adds message_id to its
			# unread-notification set (badge + mark-read-on-view).
			frappe.publish_realtime(
				"raven_reaction_notification",
				{"message_id": self.message},
				user=message_owner,
				after_commit=True,
			)

	def after_delete(self):
		# Update the count for the current reaction
		calculate_message_reaction(self.message, self.channel_id)
		message_owner = frappe.get_cached_value("Raven Message", self.message, "owner")
		if message_owner and message_owner != frappe.session.user:
			# `removed`: the client can't know locally whether the message still has
			# OTHER unread reactions, so it reconciles its unread set instead of
			# blindly deleting the id.
			frappe.publish_realtime(
				"raven_reaction_notification",
				{"message_id": self.message, "removed": True},
				user=message_owner,
				after_commit=True,
			)


def on_doctype_update():
	frappe.db.add_unique(
		"Raven Message Reaction",
		fields=["message", "owner", "reaction_escaped"],
		constraint_name="unique_reaction",
	)
	frappe.db.add_index("Raven Message Reaction", ["owner", "creation"])

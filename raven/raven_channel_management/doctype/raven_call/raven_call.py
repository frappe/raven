# Copyright (c) 2027, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from datetime import datetime

import frappe
from frappe.model.document import Document
from frappe.utils import get_datetime

from raven.calls.counts import publish_people_count


class RavenCall(Document):
	# begin: auto-generated types
	# This code is auto-generated. Do not modify anything in this block.

	from typing import TYPE_CHECKING

	if TYPE_CHECKING:
		from frappe.types import DF

		from raven.raven_channel_management.doctype.raven_call_participant.raven_call_participant import (
			RavenCallParticipant,
		)

		channel_id: DF.Link
		ended_at: DF.Datetime | None
		incarnation: DF.Int
		participants: DF.Table[RavenCallParticipant]
		room: DF.Data
		started_at: DF.Datetime | None
		status: DF.Literal["Live", "Ended"]
	# end: auto-generated types

	def add_participant(self, connection: str, user: str, joined_at: datetime) -> None:
		if self.find_participant(connection):
			return
		self.append("participants", {"user": user, "connection": connection, "joined_at": joined_at})
		self.started_at = self.started_at or joined_at
		self.save_and_publish()

	def remove_participant(self, connection: str, left_at: datetime) -> None:
		participant = self.find_participant(connection)
		if participant and not participant.left_at:
			participant.left_at = left_at
			self.save_and_publish()

	def end(self, ended_at: datetime) -> None:
		for participant in self.present_participants:
			participant.left_at = ended_at
		# Flock ends an empty session some time after the last person left.
		self.ended_at = max((get_datetime(row.left_at) for row in self.participants), default=ended_at)
		self.status = "Ended"
		self.save_and_publish()
		if self.participants:
			self.post_summary()

	def find_participant(self, connection: str):
		return next((row for row in self.participants if row.connection == connection), None)

	@property
	def present_participants(self) -> list:
		return [row for row in self.participants if not row.left_at]

	@property
	def people(self) -> int:
		"""Someone in two tabs counts once."""
		return len({row.user for row in self.present_participants})

	def save_and_publish(self) -> None:
		"""Only Flock's verified events get here. They come in as Guest, who has no permissions."""
		# A participant can be deleted from Raven during a call.
		self.flags.ignore_links = True
		self.save(ignore_permissions=True)
		# A late event about an old call must not replace what clients show for the one after it.
		if not self.has_newer_live_call():
			self.publish()

	def publish(self) -> None:
		frappe.publish_realtime(
			"raven_call_updated",
			{"channel_id": self.channel_id, "call": self.as_live_call()},
			doctype="Raven Channel",
			docname=self.channel_id,
			after_commit=True,
		)
		if self.people != self.get_doc_before_save().people:
			publish_people_count(self.channel_id, self.people)

	def has_newer_live_call(self) -> bool:
		newer = {"channel_id": self.channel_id, "status": "Live", "creation": (">", self.creation)}
		return bool(frappe.db.exists("Raven Call", newer))

	def as_live_call(self) -> dict | None:
		"""What clients show for a call. None when nobody is in it."""
		if self.status != "Live" or not self.present_participants:
			return None
		return {
			"call": self.name,
			"channel_id": self.channel_id,
			"started_at": str(self.started_at),
			"participants": [
				{"user": row.user, "connection": row.connection} for row in self.present_participants
			],
		}

	def post_summary(self) -> None:
		"""The timeline message for a finished call."""
		users = list(dict.fromkeys(row.user for row in self.participants))
		duration = int((get_datetime(self.ended_at) - get_datetime(self.started_at)).total_seconds())
		payload = {
			"event": "call_ended",
			"call": self.name,
			"duration": max(duration, 0),
			"participants": users,
		}
		frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": self.channel_id,
				"message_type": "System",
				"text": summary_text(payload["duration"], len(users)),
				"json": frappe.as_json(payload),
			}
		).insert(ignore_permissions=True)


def summary_text(duration: int, people: int) -> str:
	"""Plain English, for clients that don't render the message's json."""
	hours, minutes = divmod(max(round(duration / 60), 1), 60)
	length = f"{hours} hr {minutes} min" if hours else f"{minutes} min"
	return f"Call ended, {length}, {people} {'person' if people == 1 else 'people'}."


def start_call(session: str, channel_id: str, room: str, incarnation: int) -> None:
	"""Record the call, unless someone who joined earlier or at the same time already did.

	The caller checks that the user can join: users can't create calls themselves.
	"""
	if frappe.db.exists("Raven Call", session):
		return
	frappe.get_doc(
		{
			"doctype": "Raven Call",
			"name": session,
			"channel_id": channel_id,
			"room": room,
			"incarnation": incarnation,
			"status": "Live",
		}
	).insert(ignore_permissions=True, ignore_if_duplicate=True)


def find_live_call(channel_id: str) -> dict | None:
	"""The caller checks that the user can read the channel."""
	name = frappe.db.get_value(
		"Raven Call", {"channel_id": channel_id, "status": "Live"}, order_by="creation desc"
	)
	return frappe.get_doc("Raven Call", name).as_live_call() if name else None


def delete_calls_in_channel(channel_id: str) -> None:
	calls = frappe.get_all("Raven Call", filters={"channel_id": channel_id}, pluck="name")
	if calls:
		frappe.db.delete("Raven Call Participant", {"parent": ("in", calls)})
		frappe.db.delete("Raven Call", {"name": ("in", calls)})

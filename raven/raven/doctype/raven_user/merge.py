from collections import defaultdict
from typing import Literal

import frappe
from frappe.model.rename_doc import rename_doc
from pypika.terms import ExistsCriterion

from raven.api.reactions import calculate_message_reaction
from raven.api.search import reindex_message_in_search
from raven.raven.doctype.raven_user.raven_user import is_same_user, refresh_after_user_id_change
from raven.raven_channel_management.doctype.raven_channel.raven_channel import ordered_dm_pair


def merge_raven_users(doc, method=None, old=None, new=None, merge=False):
	"""
	Frappe merges two users by renaming one onto the other, which repoints every link.
	When both have a Raven User, that would leave two Raven Users for one user and two rows
	where Raven allows one, so the old Raven User is folded into the new one first.
	"""
	if not merge:
		return
	source = frappe.db.get_value("Raven User", {"name": old, "type": "User"})
	target = frappe.db.get_value("Raven User", {"name": new.strip().lower(), "type": "User"})
	if source and target:
		RavenUserMerge(source, target).run()


class RavenUserMerge:
	def __init__(self, source: str, target: str):
		self.source = source
		self.target = target

	def run(self):
		fold_memberships("Raven Channel Member", "user_id", self.source, self.target, "channel_id")
		fold_memberships("Raven Workspace Member", "user", self.source, self.target, "workspace")
		self.merge_direct_messages()
		self.keep_target_poll_votes()
		self.merge_reactions()
		fold_rows("Raven Year Recap", "user", self.source, self.target, ["year"])
		repoint_notification_recipients("User", self.source, self.target)
		self.hand_over_scheduled_messages()
		rename_doc(
			"Raven User",
			self.source,
			self.target,
			merge=True,
			force=True,
			ignore_permissions=True,
			show_alert=False,
		)
		refresh_after_user_id_change(self.source, self.target, drop_duplicates=True)

	def merge_direct_messages(self):
		for pair, direct_messages in self.direct_messages_by_merged_pair().items():
			if any(self.times_source_is_in(channel) for channel in direct_messages):
				self.merge_into_one_direct_message(pair, direct_messages)

	def direct_messages_by_merged_pair(self) -> dict[tuple[str, str], list[frappe._dict]]:
		either_user = ("in", [self.source, self.target])
		direct_messages = frappe.get_all(
			"Raven Channel",
			filters={"is_direct_message": 1},
			or_filters={"dm_user_1": either_user, "dm_user_2": either_user},
			fields=["name", "dm_user_1", "dm_user_2"],
			order_by="creation",
		)
		by_merged_pair = defaultdict(list)
		for channel in direct_messages:
			by_merged_pair[self.pair_after_merge(channel)].append(channel)
		return by_merged_pair

	def pair_after_merge(self, channel: frappe._dict) -> tuple[str, str]:
		return ordered_dm_pair(
			self.user_after_merge(channel.dm_user_1), self.user_after_merge(channel.dm_user_2)
		)

	def user_after_merge(self, user: str) -> str:
		if is_same_user(user, self.source):
			return self.target
		return stored_user_id(user)

	def times_source_is_in(self, channel: frappe._dict) -> int:
		return sum(is_same_user(user, self.source) for user in (channel.dm_user_1, channel.dm_user_2))

	def merge_into_one_direct_message(
		self, pair: tuple[str, str], direct_messages: list[frappe._dict]
	):
		surviving, *merged_away = sorted(direct_messages, key=self.times_source_is_in)
		for channel in merged_away:
			move_channel_into(channel.name, surviving.name)
		first_user, second_user = pair
		frappe.db.set_value(
			"Raven Channel",
			surviving.name,
			{
				"dm_user_1": first_user,
				"dm_user_2": second_user,
				"channel_name": f"{first_user} _ {second_user}",
				"is_self_message": first_user == second_user,
			},
			update_modified=False,
		)

	def keep_target_poll_votes(self):
		for vote in rows_shared_with_target(
			"Raven Poll Vote", "user_id", self.source, self.target, ["poll_id"]
		):
			frappe.delete_doc("Raven Poll Vote", vote.name, ignore_permissions=True)

	def merge_reactions(self):
		duplicates = fold_rows(
			"Raven Message Reaction",
			"owner",
			self.source,
			self.target,
			["message", "reaction_escaped"],
		)
		for message in {reaction.message for reaction in duplicates}:
			calculate_message_reaction(message, do_not_publish=True)

	def hand_over_scheduled_messages(self):
		frappe.db.set_value(
			"Raven Scheduled Message",
			{"owner": self.source},
			"owner",
			self.target,
			update_modified=False,
		)


def stored_user_id(user: str) -> str:
	"""MariaDB ignores case when it finds the user, so this returns the ID as the Raven User has it."""
	return frappe.db.get_value("Raven User", user) or user


def move_channel_into(source_channel: str, target_channel: str):
	moved_messages = messages_in_channel_and_its_threads(source_channel)
	keep_latest_activity(source_channel, target_channel)
	fold_memberships("Raven Channel Member", "channel_id", source_channel, target_channel, "user_id")
	fold_rows("Raven Pinned Channels", "channel_id", source_channel, target_channel, ["parent"])
	repoint_notification_recipients("Channel", source_channel, target_channel)
	if frappe.db.exists("Raven Grouped Channels", {"channel_id": target_channel}):
		frappe.db.delete("Raven Grouped Channels", {"channel_id": source_channel})
	rename_doc(
		"Raven Channel",
		source_channel,
		target_channel,
		merge=True,
		force=True,
		ignore_permissions=True,
		show_alert=False,
	)
	if moved_messages:
		frappe.enqueue(
			reindex_messages,
			message_ids=moved_messages,
			queue="long",
			enqueue_after_commit=True,
		)


def repoint_notification_recipients(
	channel_type: Literal["User", "Channel"], source: str, target: str
):
	fold_rows(
		"Raven Document Notification Recipients",
		"value",
		source,
		target,
		["parent"],
		variable_type="Static",
		channel_type=channel_type,
	)


def keep_latest_activity(source_channel: str, target_channel: str):
	activity_fields = [
		"last_message_timestamp",
		"last_message_details",
		"last_message_id",
	]
	source_activity = frappe.db.get_value(
		"Raven Channel", source_channel, activity_fields, as_dict=True
	)
	target_timestamp = frappe.db.get_value("Raven Channel", target_channel, "last_message_timestamp")
	if source_activity.last_message_timestamp and (
		not target_timestamp or source_activity.last_message_timestamp > target_timestamp
	):
		frappe.db.set_value("Raven Channel", target_channel, source_activity, update_modified=False)


def messages_in_channel_and_its_threads(channel_id: str) -> list[str]:
	messages = frappe.get_all(
		"Raven Message", filters={"channel_id": channel_id}, fields=["name", "is_thread"]
	)
	threads = [message.name for message in messages if message.is_thread]
	replies = (
		frappe.get_all("Raven Message", filters={"channel_id": ("in", threads)}, pluck="name")
		if threads
		else []
	)
	return [message.name for message in messages] + replies


def fold_memberships(doctype: str, merged_field: str, source: str, target: str, key_field: str):
	admin_keys = frappe.get_all(doctype, {merged_field: source, "is_admin": 1}, pluck=key_field)
	if admin_keys:
		frappe.db.set_value(
			doctype, {merged_field: target, key_field: ("in", admin_keys)}, "is_admin", 1
		)
	fold_rows(doctype, merged_field, source, target, [key_field])


def fold_rows(
	doctype: str,
	merged_field: str,
	source: str,
	target: str,
	key_fields: list[str],
	**row_filters: str,
) -> list[frappe._dict]:
	"""Moves the source's rows to the target and returns the ones dropped as duplicates."""
	duplicates = rows_shared_with_target(
		doctype, merged_field, source, target, key_fields, **row_filters
	)
	delete_rows(doctype, duplicates)
	frappe.db.set_value(
		doctype, {merged_field: source, **row_filters}, merged_field, target, update_modified=False
	)
	return duplicates


def rows_shared_with_target(
	doctype: str,
	merged_field: str,
	source: str,
	target: str,
	key_fields: list[str],
	**row_filters: str,
) -> list[frappe._dict]:
	"""
	The database compares the keys, so they match exactly when its unique keys would clash.
	Those never treat empty (NULL) values as equal.
	"""
	source_row = frappe.qb.DocType(doctype).as_("source_row")
	target_row = frappe.qb.DocType(doctype).as_("target_row")
	target_twin = (
		frappe.qb.from_(target_row).select(target_row.name).where(target_row[merged_field] == target)
	)
	for field in key_fields:
		target_twin = target_twin.where(target_row[field] == source_row[field])
	for field, value in row_filters.items():
		target_twin = target_twin.where(target_row[field] == value)
	shared = (
		frappe.qb.from_(source_row)
		.select(source_row.name, *[source_row[field] for field in key_fields])
		.where(source_row[merged_field] == source)
	)
	for field, value in row_filters.items():
		shared = shared.where(source_row[field] == value)
	return shared.where(ExistsCriterion(target_twin)).run(as_dict=True)


def delete_rows(doctype: str, rows: list[frappe._dict]):
	if rows:
		frappe.db.delete(doctype, {"name": ("in", [row.name for row in rows])})


def reindex_messages(message_ids: list[str]):
	for message_id in message_ids:
		reindex_message_in_search(message_id)

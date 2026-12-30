import frappe
from frappe.model.rename_doc import rename_doc

from raven.api.reactions import calculate_message_reaction
from raven.api.search import reindex_message_in_search
from raven.raven.doctype.raven_user.raven_user import refresh_after_user_id_change
from raven.raven_channel_management.doctype.raven_channel.raven_channel import ordered_dm_pair


def merge_raven_users(doc, method=None, old=None, new=None, merge=False):
	"""
	Frappe merges two users by renaming one onto the other, which repoints every link.
	When both have a Raven User, that would leave two Raven Users for one user and two rows
	where Raven allows one, so the old Raven User is folded into the new one first.
	"""
	if not merge or frappe.db.get_value("Raven User", old, "type") != "User":
		return
	if frappe.db.exists("Raven User", new):
		RavenUserMerge(old, new).run()


class RavenUserMerge:
	def __init__(self, source: str, target: str):
		self.source = source
		self.target = target

	def run(self):
		self.merge_direct_messages()
		self.keep_one_membership("Raven Channel Member", "user_id", "channel_id")
		self.keep_one_membership("Raven Workspace Member", "user", "workspace")
		self.keep_target_poll_votes()
		self.keep_target_reactions()
		self.keep_target_year_recaps()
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
		refresh_after_user_id_change(self.source, self.target)

	def merge_direct_messages(self):
		direct_messages = frappe.get_all(
			"Raven Channel",
			filters={"is_direct_message": 1},
			or_filters={"dm_user_1": self.source, "dm_user_2": self.source},
			fields=["name", "dm_user_1", "dm_user_2"],
		)
		for direct_message in direct_messages:
			self.merge_direct_message(direct_message)

	def merge_direct_message(self, direct_message: frappe._dict):
		first_user, second_user = ordered_dm_pair(
			*(
				self.target if user == self.source else user
				for user in (direct_message.dm_user_1, direct_message.dm_user_2)
			)
		)
		existing_channel = frappe.db.get_value(
			"Raven Channel",
			{"is_direct_message": 1, "dm_user_1": first_user, "dm_user_2": second_user},
		)
		if existing_channel:
			move_channel_into(direct_message.name, existing_channel)
			return
		frappe.db.set_value(
			"Raven Channel",
			direct_message.name,
			{
				"dm_user_1": first_user,
				"dm_user_2": second_user,
				"channel_name": f"{first_user} _ {second_user}",
				"is_self_message": first_user == second_user,
			},
			update_modified=False,
		)

	def keep_one_membership(self, doctype: str, user_field: str, group_field: str):
		duplicates = self.source_rows_shared_with_target(
			doctype, user_field, [group_field], ["is_admin"]
		)
		admin_groups = [row[group_field] for row in duplicates if row.is_admin]
		if admin_groups:
			frappe.db.set_value(
				doctype,
				{user_field: self.target, group_field: ("in", admin_groups)},
				"is_admin",
				1,
			)
		delete_rows(doctype, duplicates)

	def keep_target_poll_votes(self):
		for vote in self.source_rows_shared_with_target("Raven Poll Vote", "user_id", ["poll_id"]):
			frappe.delete_doc("Raven Poll Vote", vote.name, ignore_permissions=True)

	def keep_target_reactions(self):
		duplicates = self.source_rows_shared_with_target(
			"Raven Message Reaction",
			"owner",
			["message", "reaction_escaped"],
			["channel_id"],
		)
		delete_rows("Raven Message Reaction", duplicates)
		for message, channel_id in {(reaction.message, reaction.channel_id) for reaction in duplicates}:
			calculate_message_reaction(message, channel_id, do_not_publish=True)

	def keep_target_year_recaps(self):
		delete_rows(
			"Raven Year Recap",
			self.source_rows_shared_with_target("Raven Year Recap", "user", ["year"]),
		)

	def hand_over_scheduled_messages(self):
		frappe.db.set_value(
			"Raven Scheduled Message",
			{"owner": self.source},
			"owner",
			self.target,
			update_modified=False,
		)

	def source_rows_shared_with_target(
		self,
		doctype: str,
		user_field: str,
		key_fields: list[str],
		extra_fields: list[str] | None = None,
	) -> list[frappe._dict]:
		def key(row: frappe._dict) -> tuple:
			return tuple(row[field] for field in key_fields)

		target_keys = {
			key(row)
			for row in frappe.get_all(doctype, filters={user_field: self.target}, fields=key_fields)
		}
		source_rows = frappe.get_all(
			doctype,
			filters={user_field: self.source},
			fields=["name", *key_fields, *(extra_fields or [])],
		)
		return [row for row in source_rows if key(row) in target_keys]


def move_channel_into(source_channel: str, target_channel: str):
	moved_messages = messages_in_channel_and_its_threads(source_channel)
	keep_latest_activity(source_channel, target_channel)
	frappe.db.delete("Raven Channel Member", {"channel_id": source_channel})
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


def delete_rows(doctype: str, rows: list[frappe._dict]):
	if rows:
		frappe.db.delete(doctype, {"name": ("in", [row.name for row in rows])})


def reindex_messages(message_ids: list[str]):
	for message_id in message_ids:
		reindex_message_in_search(message_id)

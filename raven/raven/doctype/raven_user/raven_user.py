# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.model.rename_doc import rename_doc
from frappe.query_builder.functions import Replace
from frappe.utils.data import get_datetime, get_url, now_datetime

from raven.utils import delete_member_caches


class RavenUser(Document):
	# begin: auto-generated types
	# This code is auto-generated. Do not modify anything in this block.

	from typing import TYPE_CHECKING

	if TYPE_CHECKING:
		from frappe.types import DF

		from raven.raven.doctype.raven_grouped_channels.raven_grouped_channels import (
			RavenGroupedChannels,
		)
		from raven.raven.doctype.raven_pinned_channels.raven_pinned_channels import RavenPinnedChannels
		from raven.raven.doctype.raven_user_pinned_workspaces.raven_user_pinned_workspaces import (
			RavenUserPinnedWorkspaces,
		)
		from raven.raven_channel_management.doctype.raven_channel_groups.raven_channel_groups import (
			RavenChannelGroups,
		)

		availability_expires_at: DF.Datetime | None
		availability_status: DF.Literal["", "Available", "Away", "Do not disturb", "Invisible"]
		bot: DF.Link | None
		channel_groups: DF.Table[RavenChannelGroups]
		chat_style: DF.Literal["Simple", "Left-Right"]
		contact_number: DF.Data | None
		custom_status: DF.Data | None
		custom_status_expires_at: DF.Datetime | None
		enabled: DF.Check
		filter_joined_channels: DF.Check
		filter_recent_activity: DF.Check
		first_name: DF.Data | None
		full_name: DF.Data
		grouped_channels: DF.Table[RavenGroupedChannels]
		hide_read_receipts: DF.Check
		last_mention_viewed_on: DF.Datetime | None
		link_previews: DF.Literal["Link Hover", "Preview Card"]
		onboarded: DF.Check
		open_channel_automatically: DF.Check
		open_direct_message_automatically: DF.Check
		pinned_channels: DF.Table[RavenPinnedChannels]
		pinned_workspaces: DF.Table[RavenUserPinnedWorkspaces]
		quiet_hours_nudge: DF.Literal["No Nudge", "Nudge", "Auto Silent"]
		sort_channels_by: DF.Literal["Alphabetical Order", "Recent Activity", "Unreads First"]
		time_format: DF.Literal["12-hour", "24-hour"]
		type: DF.Literal["User", "Bot"]
		user: DF.Link | None
		user_image: DF.AttachImage | None
	# end: auto-generated types

	def autoname(self):
		if self.type == "Bot":
			self.name = self.bot
		else:
			self.name = self.user

	def before_validate(self):
		if self.user:
			self.type = "User"
		if not self.full_name:
			self.full_name = self.first_name
		# A profile rename writes only `full_name`; `first_name` is otherwise
		# seeded from the linked User (fetch_if_empty) and would stay stale
		# forever — short displays like the typing indicator read it. Re-derive
		# it whenever the full name changes, unless this save also set
		# `first_name` explicitly (an explicit edit wins).
		if (
			self.full_name
			and self.has_value_changed("full_name")
			and not self.has_value_changed("first_name")
		):
			self.first_name = self.full_name.split(" ")[0]

	def validate(self):
		if self.type == "Bot" and not self.bot:
			frappe.throw(_("Bot is mandatory"))

		if self.type == "User" and not self.user:
			frappe.throw(_("User is mandatory"))

		self.validate_channel_group_names()
		self.validate_status_expiry()

	def validate_status_expiry(self):
		now = now_datetime()
		for value_field, expiry_field, untimed in (
			("availability_status", "availability_expires_at", ("", "Available")),
			("custom_status", "custom_status_expires_at", ("",)),
		):
			if (self.get(value_field) or "") in untimed:
				self.set(expiry_field, None)
			expiry = self.get(expiry_field)
			if not expiry:
				continue
			try:
				expiry = get_datetime(expiry)
			except (ValueError, TypeError, OverflowError):
				expiry = None
			# Datetime fields hold naive server time; an offset can't be compared to now.
			if not expiry or expiry.tzinfo:
				frappe.throw(
					_("{0} is not a valid date and time.").format(_(self.meta.get_label(expiry_field)))
				)
			# Past its end time: cleared on any save, so resending the old end time can't revive it.
			if expiry <= now:
				self.set(value_field, "")
				self.set(expiry_field, None)

	def validate_channel_group_names(self):
		"""
		Group names must be unique per user — grouped_channels references a group
		by name, so duplicates within one user would corrupt channel assignment.
		Enforced here because the DB cannot express "unique per parent".

		"Favorites" is reserved: the sidebar renders it as a pseudo-group backed by
		pinned_channels, not a channel_groups row. A real group with that name would
		collide with it — clients route "Favorites" assignments to the pin list, so
		the group could never receive a channel, and empty groups are not rendered.
		The web client refuses the name; this covers API and older-client writers.
		"""
		seen = set()
		for group in self.channel_groups or []:
			name = (group.group_name or "").strip().casefold()
			if name == "favorites":
				frappe.throw(_("Group name {0} is reserved.").format(frappe.bold(group.group_name)))
			if name in seen:
				frappe.throw(_("Group name {0} is already used.").format(frappe.bold(group.group_name)))
			seen.add(name)

	def before_insert(self):
		if self.type != "Bot":
			self.update_photo_from_user()

	def after_insert(self):
		self.invalidate_user_list_cache()

	def on_update(self):
		self.invalidate_user_list_cache()

	def on_trash(self):
		"""
		Remove the Raven User from all channels
		"""
		# Delete all non-admin channel memberships.
		frappe.db.delete("Raven Channel Member", {"user_id": self.user, "is_admin": 0})

		# Admin channel memberships need to be deleted manually since admins will be transferred
		channel_members = frappe.get_all(
			"Raven Channel Member", filters={"user_id": self.user, "is_admin": 1}
		)
		for channel_member in channel_members:
			frappe.delete_doc("Raven Channel Member", channel_member.name, ignore_permissions=True)
		# Workspace memberships link this doc; left behind they block the delete.
		workspace_members = frappe.get_all("Raven Workspace Member", filters={"user": self.name})
		for workspace_member in workspace_members:
			frappe.delete_doc("Raven Workspace Member", workspace_member.name, ignore_permissions=True)
		# Raven Reminder.user links this doc by name (not the frappe user id)
		frappe.db.delete("Raven Reminder", {"user": self.name})
		# Scheduled messages are owned by the frappe user. Left behind, the sweep would
		# try to send them as a user who no longer exists on every run. Bots have no user.
		if self.user:
			from raven.raven_messaging.doctype.raven_scheduled_message.raven_scheduled_message import (
				delete_scheduled_messages,
			)

			delete_scheduled_messages({"owner": self.user})

	def after_delete(self):
		"""
		Remove the Raven User role from the user.

		The role row is deleted directly rather than through a User save. A save
		here runs every app's on_update hooks on the User, and when the User
		itself is being deleted that let other apps recreate records mid-delete
		and fail the deletion. When the User is being deleted its role rows go
		with it, so there is nothing to do.
		"""
		if self.user and not self.flags.user_being_deleted:
			frappe.db.delete("Has Role", {"parent": self.user, "parenttype": "User", "role": "Raven User"})
			frappe.clear_cache(user=self.user)

		self.invalidate_user_list_cache()

	def invalidate_user_list_cache(self):

		from raven.api.raven_users import get_users

		get_users.clear_cache()

	def update_photo_from_user(self):
		"""
		A public photo on the User is used as it is: everyone can load it. A private one is only
		readable by those who can read the User, so a copy is attached to the Raven User instead,
		which every Raven user can read. Frappe makes that copy by fetching the file's full URL.
		"""
		user_image = frappe.db.get_value("User", self.user, "user_image")
		if self.user_image or not isinstance(user_image, str):
			return

		if user_image.startswith("/files/"):
			self.user_image = user_image
			return

		if user_image.startswith("/"):
			user_image = get_url(user_image)

		try:
			if user_image and not self.user_image:
				image_file = frappe.get_doc(
					{
						"doctype": "File",
						"file_url": user_image,
						"attached_to_doctype": "Raven User",
						"attached_to_name": self.user,
						"attached_to_field": "user_image",
						"is_private": 1,
					}
				).insert(ignore_permissions=True)
				self.user_image = image_file.file_url
		except Exception:
			pass


def add_user_to_raven(doc, method):
	# called when the user is inserted or updated
	# If the auto-create setting is set to True, check if the user is a System user. If yes, then create a Raven User record for the user.
	# Else, check if the user has a Raven User role. If yes, then create a Raven User record for the user if not already created.

	# If the user is already added to Raven, do nothing.
	if frappe.db.exists("Raven User", {"user": doc.name}):
		# Check if the role is still present. If not, then inactivate the Raven User record.
		has_raven_role = False
		for role in doc.get("roles"):
			if role.role == "Raven User":
				has_raven_role = True
				break

		if has_raven_role:
			raven_user = frappe.get_doc("Raven User", {"user": doc.name})
			if not raven_user.full_name:
				raven_user.full_name = doc.full_name or doc.first_name

			if not raven_user.first_name:
				raven_user.first_name = doc.first_name
			raven_user.enabled = doc.enabled
			raven_user.save(ignore_permissions=True)
		else:
			raven_user = frappe.get_doc("Raven User", {"user": doc.name})
			if not raven_user.full_name:
				raven_user.full_name = doc.full_name or doc.first_name

			if not raven_user.first_name:
				raven_user.first_name = doc.first_name
			raven_user.enabled = 0
			raven_user.save(ignore_permissions=True)
	else:
		# Raven user does not exist.
		# Only create raven user if it exists in the system.
		if frappe.db.exists("User", doc.name):
			# Check if the user is a system user.
			auto_add = False
			if doc.user_type == "System User":
				auto_add = frappe.db.get_single_value("Raven Settings", "auto_add_system_users")

			if auto_add or "Raven User" in [d.role for d in doc.get("roles")]:
				doc.append("roles", {"role": "Raven User"})
				# Create a Raven User record for the user.
				raven_user = frappe.new_doc("Raven User")
				raven_user.user = doc.name
				raven_user.full_name = doc.full_name or doc.first_name
				raven_user.first_name = doc.first_name
				raven_user.contact_number = doc.mobile_no
				raven_user.enabled = doc.enabled
				raven_user.insert(ignore_permissions=True)


def remove_user_from_raven(doc, method):
	# called when the user is deleted
	# If the user is deleted, then delete the Raven User record for the user.
	# Their year recaps link to the User, which would block the deletion.
	frappe.db.delete("Raven Year Recap", {"user": doc.name})
	if frappe.db.exists("Raven User", {"user": doc.name}):
		raven_user = frappe.get_doc("Raven User", {"user": doc.name})
		raven_user.flags.user_being_deleted = True
		raven_user.delete(ignore_permissions=True)


def rename_raven_user(doc, method=None, old=None, new=None, merge=False):
	"""
	A User's ID changed. The Raven User is named after it, so it is renamed too, which
	updates every Link to it. The IDs Raven keeps as text are rewritten in a background
	job: that touches the whole messages table, which must not hold up the rename.
	Frappe itself rewrites owner and modified_by everywhere, the same way.
	"""
	if not old or not new or not frappe.db.exists("Raven User", old):
		return
	if not frappe.db.exists("Raven User", new):
		# The User rename already passed its own permission check.
		rename_doc("Raven User", old, new, force=True, ignore_permissions=True, show_alert=False)
	refresh_after_user_id_change(old, new)


def is_same_user(user: str, other_user: str) -> bool:
	"""MariaDB ignores case when it compares user IDs, so the same user can be stored in two cases."""
	return user.casefold() == other_user.casefold()


def refresh_after_user_id_change(old: str, new: str, drop_duplicates: bool = False):
	delete_member_caches(
		frappe.get_all("Raven Channel Member", filters={"user_id": new}, pluck="channel_id"),
		frappe.get_all("Raven Workspace Member", filters={"user": new}, pluck="workspace"),
	)
	raven_user = frappe.get_doc("Raven User", new)
	raven_user.invalidate_user_list_cache()
	frappe.db.after_commit.add(raven_user.invalidate_user_list_cache)

	frappe.enqueue(
		rewrite_user_id_in_messages,
		old=old,
		new=new,
		drop_duplicates=drop_duplicates,
		queue="long",
		timeout=36000,
		enqueue_after_commit=True,
	)


def is_rename_committed(old: str, new: str) -> bool:
	"""
	A rename that was rolled back can still run its queued job, and then the old Raven User is
	still there. The Raven User is checked, not the User: Frappe can commit the Raven merge and
	run this job before it deletes the old User. A rename that only changes case keeps the same
	Raven User.
	"""
	return is_same_user(old, new) or not frappe.db.exists("Raven User", old)


def rewrite_user_id_in_messages(old: str, new: str, drop_duplicates: bool = False):
	"""
	Mentions keep the user ID as plain text, and a message's reactions and likes keep user
	lists inside JSON, so none of them follow a rename. Reactions are rewritten only on the
	messages the user reacted to, found through the reaction rows.
	"""
	if not is_rename_committed(old, new):
		return
	if drop_duplicates:
		drop_duplicate_mentions(old, new)
		drop_duplicate_saves(old, new)
	mention = frappe.qb.DocType("Raven Mention")
	frappe.qb.update(mention).set(mention.user, new).where(mention.user == old).run()

	# The IDs sit quoted inside JSON, so the quoted form is what is replaced.
	quoted_old, quoted_new = json.dumps(old), json.dumps(new)
	message = frappe.qb.DocType("Raven Message")
	reacted = frappe.get_all(
		"Raven Message Reaction", filters={"owner": ("in", [old, new])}, pluck="message", distinct=True
	)
	if reacted:
		(
			frappe.qb.update(message)
			.set(message.message_reactions, Replace(message.message_reactions, quoted_old, quoted_new))
			.where(message.name.isin(reacted))
		).run()
	liked_by = message._liked_by
	(
		frappe.qb.update(message)
		.set(liked_by, Replace(liked_by, quoted_old, quoted_new))
		.where(liked_by.like(f"%{quoted_old}%"))
	).run()


def drop_duplicate_mentions(old: str, new: str):
	mentions = frappe.get_all(
		"Raven Mention", {"user": ("in", [old, new])}, ["name", "parent", "user"]
	)
	messages_mentioning_new = {
		mention.parent for mention in mentions if is_same_user(mention.user, new)
	}
	duplicates = [
		mention.name
		for mention in mentions
		if is_same_user(mention.user, old) and mention.parent in messages_mentioning_new
	]
	if duplicates:
		frappe.db.delete("Raven Mention", {"name": ("in", duplicates)})


def drop_duplicate_saves(old: str, new: str):
	message = frappe.qb.DocType("Raven Message")
	saved_by_both = (
		frappe.qb.from_(message)
		.select(message.name, message._liked_by)
		.where(message._liked_by.like(f"%{json.dumps(old)}%"))
		.where(message._liked_by.like(f"%{json.dumps(new)}%"))
		.for_update()
	).run(as_dict=True)
	for saved_message in saved_by_both:
		savers = [
			new if is_same_user(user, old) or is_same_user(user, new) else user
			for user in json.loads(saved_message._liked_by)
		]
		frappe.db.set_value(
			"Raven Message",
			saved_message.name,
			"_liked_by",
			json.dumps(list(dict.fromkeys(savers))),
			update_modified=False,
		)

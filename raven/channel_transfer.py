import frappe
from frappe import _

from raven.notification import unsubscribe_user_to_topic
from raven.utils import (
	create_channel_moved_system_message,
	delete_channel_members_cache,
	delete_member_caches,
	get_workspace_member,
	is_channel_member,
)


class ChannelTransfer:
	"""
	Moves a Public/Private channel and its threads to another workspace.
	The channel keeps its ID: only the `workspace` field changes.
	"""

	def __init__(self, channel_id: str, target_workspace: str, add_missing_members: bool = False):
		self.channel_id = channel_id
		self.target_workspace = target_workspace
		self.add_missing_members = add_missing_members
		self.source_workspace, self.channel_type = frappe.db.get_value(
			"Raven Channel", channel_id, ["workspace", "type"]
		) or (None, None)

	def run(self):
		# First, so a refusal tells nothing about the channel or the target workspace.
		self.check_permission()
		self.channel = frappe.get_doc("Raven Channel", self.channel_id)
		self.validate()
		self.thread_ids = self.get_thread_ids()
		self.reconcile_members()
		self.move()
		create_channel_moved_system_message(
			self.channel_id, self.source_workspace, self.target_workspace
		)
		self.ensure_channel_admin()

	def check_permission(self):
		"""Every refusal reads the same, an unknown channel included."""
		allowed = (
			self.administers(self.source_workspace)
			and self.administers(self.target_workspace)
			and self.can_see_channel()
		)
		if not allowed:
			frappe.throw(_("You don't have permission to modify this channel"), frappe.PermissionError)

	def administers(self, workspace: str | None):
		member = workspace and get_workspace_member(workspace)
		return bool(member and member.get("is_admin"))

	def can_see_channel(self):
		"""A private channel is hidden from everyone but its members, workspace admins too."""
		return self.channel_type != "Private" or is_channel_member(self.channel_id)

	def validate(self):
		channel = self.channel
		if channel.type not in ("Public", "Private"):
			frappe.throw(_("Only Public or Private channels can be transferred"))
		# Both are Private channels too.
		if channel.is_direct_message or channel.is_thread:
			frappe.throw(_("This channel type cannot be transferred"))
		if self.target_workspace == self.source_workspace:
			frappe.throw(_("The channel is already in this workspace"))
		if self.name_taken_in_target():
			frappe.throw(_("A channel with this name already exists in the target workspace"))

	def name_taken_in_target(self):
		return frappe.db.exists(
			"Raven Channel",
			{
				"workspace": self.target_workspace,
				"channel_name": self.channel.channel_name,
				"is_direct_message": 0,
			},
		)

	def get_thread_ids(self):
		"""A thread is a channel named after the message that started it."""
		message = frappe.qb.DocType("Raven Message")
		thread = frappe.qb.DocType("Raven Channel")
		return (
			frappe.qb.from_(thread)
			.join(message)
			.on(thread.channel_name == message.name)
			.select(thread.name)
			.where(thread.is_thread == 1)
			.where(message.channel_id == self.channel_id)
			.run(pluck=True)
		)

	def reconcile_members(self):
		"""Members outside the target workspace join it or leave the channel."""
		missing = self.get_members_outside_target()
		if not missing:
			return
		if self.add_missing_members:
			self.add_to_target_workspace(missing)
		else:
			self.remove_from_channel(missing)

	def get_members_outside_target(self):
		# From the tables: the caches leave out disabled users and can be out of date.
		members = frappe.get_all(
			"Raven Channel Member", {"channel_id": self.channel_id}, pluck="user_id"
		)
		in_target = frappe.get_all(
			"Raven Workspace Member",
			{"workspace": self.target_workspace, "user": ["in", members]},
			pluck="user",
		)
		return [user_id for user_id in members if user_id not in in_target]

	def add_to_target_workspace(self, user_ids: list[str]):
		for user_id in user_ids:
			member = frappe.get_doc(
				{"doctype": "Raven Workspace Member", "workspace": self.target_workspace, "user": user_id}
			)
			# Dropped once, below.
			member.flags.ignore_cache_invalidation = True
			member.insert(ignore_permissions=True)
		# Now and after commit: a read in between would cache the list without them.
		delete_member_caches([], [self.target_workspace])

	def remove_from_channel(self, user_ids: list[str]):
		"""
		Deletes the rows directly: the member hooks would post "left" messages
		and archive a channel left with no members.
		"""
		channel_ids = [self.channel_id, *self.thread_ids]
		filters = {"channel_id": ["in", channel_ids], "user_id": ["in", user_ids]}
		rows = frappe.get_all("Raven Channel Member", filters, ["channel_id", "user_id"], as_list=True)
		frappe.enqueue(
			unsubscribe_from_topics, subscriptions=rows, queue="long", enqueue_after_commit=True
		)
		frappe.db.delete("Raven Channel Member", filters)
		for channel_id in {row[0] for row in rows}:
			delete_channel_members_cache(channel_id)

	def move(self):
		"""Saving the channel tells every client to reload its channel list."""
		self.channel.workspace = self.target_workspace
		self.channel.flags.ignore_channel_member_check = True
		self.channel.save(ignore_permissions=True)
		if self.thread_ids:
			thread = frappe.qb.DocType("Raven Channel")
			frappe.qb.update(thread).set(thread.workspace, self.target_workspace).where(
				thread.name.isin(self.thread_ids)
			).run()

	def ensure_channel_admin(self):
		"""The move can remove the channel's only admin: the oldest member takes over."""
		filters = {"channel_id": self.channel_id}
		if frappe.db.exists("Raven Channel Member", {**filters, "is_admin": 1}):
			return
		oldest = frappe.db.get_value("Raven Channel Member", filters, "name", order_by="creation asc")
		if oldest:
			member = frappe.get_doc("Raven Channel Member", oldest)
			member.is_admin = 1
			member.save(ignore_permissions=True)


def unsubscribe_from_topics(subscriptions: list[tuple[str, str]]):
	"""
	Ends the push subscription of each (channel, user) pair. A background job,
	and queued after commit: every pair is a request to the push service, and
	a move that rolls back keeps its members subscribed.
	"""
	for channel_id, user_id in subscriptions:
		unsubscribe_user_to_topic(channel_id, user_id)

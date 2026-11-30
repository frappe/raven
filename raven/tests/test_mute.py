import frappe
from frappe.tests import IntegrationTestCase

from raven.api.raven_channel import create_direct_message_channel
from raven.api.raven_channel_member import set_channel_muted
from raven.notification import group_push_recipients
from raven.utils import get_channel_members

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]

MEMBER = "test1@example.com"
OTHER_MEMBER = "test3@example.com"
OUTSIDER = "test2@example.com"


class TestMute(IntegrationTestCase):
	def setUp(self):
		for email in ("test@example.com", MEMBER, OUTSIDER, OTHER_MEMBER):
			frappe.get_doc("User", email).add_roles("Raven User")
		frappe.set_user("test@example.com")

		workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Mute Test Workspace", "type": "Public"}
		).insert()
		self.channel = frappe.get_doc(
			{
				"doctype": "Raven Channel",
				"channel_name": "mute-test-channel",
				"type": "Private",
				"workspace": workspace.name,
			}
		).insert()
		for email in (MEMBER, OTHER_MEMBER):
			frappe.get_doc(
				{"doctype": "Raven Channel Member", "channel_id": self.channel.name, "user_id": email}
			).insert(ignore_permissions=True)

		frappe.set_user(MEMBER)

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		frappe.clear_cache()

	def send(self, sender, channel_id=None, **fields):
		"""A message from `sender`. The muting member is the session user again afterwards."""
		frappe.set_user(sender)
		message = frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": channel_id or self.channel.name,
				"message_type": "Text",
				"text": "hello",
				**fields,
			}
		).insert()
		frappe.set_user(MEMBER)
		return message

	def push_groups(self, message):
		"""Who gets a push for the message: (replied to, mentioned, everyone else)."""
		channel = frappe.get_doc("Raven Channel", message.channel_id)
		return group_push_recipients(message, channel, get_channel_members(message.channel_id))

	def test_muted_member_gets_no_push_for_an_ordinary_message(self):
		set_channel_muted(self.channel.name, True)

		replied, mentioned, others = self.push_groups(self.send("test@example.com"))
		self.assertNotIn(MEMBER, replied + mentioned + others)
		self.assertIn(OTHER_MEMBER, others)

	def test_mention_reaches_a_muted_member(self):
		set_channel_muted(self.channel.name, True)
		mention = f'<p><span data-type="userMention" data-id="{MEMBER}">@Member</span> look</p>'

		_replied, mentioned, _others = self.push_groups(self.send("test@example.com", text=mention))
		self.assertIn(MEMBER, mentioned)

	def test_reply_reaches_a_muted_member(self):
		original = self.send(MEMBER)
		set_channel_muted(self.channel.name, True)

		reply = self.send("test@example.com", is_reply=1, linked_message=original.name)
		replied, _mentioned, _others = self.push_groups(reply)
		self.assertIn(MEMBER, replied)

	def test_unmute_brings_ordinary_messages_back(self):
		set_channel_muted(self.channel.name, True)
		set_channel_muted(self.channel.name, False)

		_replied, _mentioned, others = self.push_groups(self.send("test@example.com"))
		self.assertIn(MEMBER, others)

	def test_muted_dm_sends_no_push_for_an_ordinary_message(self):
		dm = create_direct_message_channel(user_id=OTHER_MEMBER)
		set_channel_muted(dm, True)

		replied, mentioned, others = self.push_groups(self.send(OTHER_MEMBER, channel_id=dm))
		self.assertNotIn(MEMBER, replied + mentioned + others)

	def test_only_a_member_can_mute(self):
		frappe.set_user(OUTSIDER)

		with self.assertRaises(frappe.PermissionError):
			set_channel_muted(self.channel.name, True)

# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase, UnitTestCase
from jinja2.exceptions import UndefinedError

from raven.raven_integrations.doctype.raven_document_notification.notification_sandbox import (
	get_context,
)
from raven.raven_integrations.doctype.raven_document_notification.raven_document_notification import (
	evaluate_condition,
	run_document_notification,
	send_raven_notifications,
)

# On IntegrationTestCase, the doctype test records and all
# link-field test record depdendencies are recursively loaded
# Use these module variables to add/remove to/from that list
EXTRA_TEST_RECORD_DEPENDENCIES = ["Raven Workspace"]
IGNORE_TEST_RECORD_DEPENDENCIES = []  # eg. ["User"]


class UnitTestRavenDocumentNotification(UnitTestCase):
	"""
	Unit tests for RavenDocumentNotification.
	Use this class for testing individual functions and methods.
	"""

	pass


class IntegrationTestRavenDocumentNotification(IntegrationTestCase):
	"""
	Integration tests for RavenDocumentNotification.
	Use this class for testing interactions between multiple components.
	"""

	def tearDown(self):
		frappe.db.rollback()
		frappe.cache().hdel("raven_doc_notifications", "Error Log")
		frappe.cache().hdel("raven_doc_notifications", "ToDo")
		frappe.flags.raven_sending_notification = False

	def notification_on(self, document_type):
		bot = frappe.get_doc(
			{"doctype": "Raven Bot", "bot_name": frappe.generate_hash("bot", 8)}
		).insert()
		return frappe.get_doc(
			{
				"doctype": "Raven Document Notification",
				"notification_name": frappe.generate_hash("notification", 8),
				"document_type": document_type,
				"send_alert_on": "New Document",
				"sender": bot.name,
				"message": "Hi",
				"recipients": [
					{"channel_type": "Channel", "variable_type": "Jinja", "value": "{{ doc.name }}"}
				],
			}
		)

	def test_a_notification_whose_channel_is_gone_can_be_disabled(self):
		channel = frappe.get_doc(
			{
				"doctype": "Raven Channel",
				"channel_name": frappe.generate_hash("gone", 8),
				"type": "Public",
				"workspace": "Public Workspace",
			}
		).insert()
		notification = self.notification_on("ToDo")
		notification.recipients[0].variable_type = "Static"
		notification.recipients[0].value = channel.name
		notification.insert()
		# A channel deleted before the delete guard existed. Bypass the guard.
		frappe.db.delete("Raven Channel", {"name": channel.name})

		notification.reload()
		with self.assertRaises(frappe.ValidationError):
			notification.save()

		# The failed save already stamped the copy in memory; start again from the saved row.
		notification.reload()
		notification.enabled = 0
		notification.save()
		self.assertEqual(
			frappe.db.get_value("Raven Document Notification", notification.name, "enabled"), 0
		)

	def test_cannot_notify_on_raven_message(self):
		with self.assertRaises(frappe.ValidationError):
			self.notification_on("Raven Message").insert()

	def seed_error_log_notification(self):
		"""Pretend an enabled notification on Error Log exists, via the cache the trigger reads."""
		frappe.cache().hset(
			"raven_doc_notifications",
			"Error Log",
			[{"name": "on-error", "send_alert_on": "New Document", "condition": None}],
		)

	def test_error_log_notification_still_fires_for_real_errors(self):
		self.seed_error_log_notification()
		with patch("frappe.enqueue") as enqueue:
			run_document_notification(frappe.new_doc("Error Log"), "after_insert")
		enqueue.assert_called_once()

	def test_failed_send_does_not_fire_the_error_log_notification(self):
		# The issue's case: the recipient channel is gone, so the send fails.
		self.seed_error_log_notification()
		notification = self.notification_on("ToDo")
		notification.recipients[0].value = "deleted-channel"
		notification.insert()

		# The log call is asserted rather than the row: newer Frappe queues Error Log writes.
		# The mock still does what the real insert would: run the Error Log's own hook, so the
		# recursion guard is what keeps the enqueue quiet.
		with patch("frappe.enqueue") as enqueue, patch("frappe.log_error") as log_error:
			log_error.side_effect = lambda *args, **kwargs: run_document_notification(
				frappe.new_doc("Error Log"), "after_insert"
			)
			send_raven_notifications(frappe.new_doc("ToDo"), [notification], "ToDo", "x")

		enqueue.assert_not_called()
		log_error.assert_called_once()
		self.assertEqual(log_error.call_args.kwargs["reference_name"], notification.name)

	def todo(self):
		return frappe.get_doc({"doctype": "ToDo", "status": "Open", "description": "500"}).insert()

	def evaluate(self, condition, doc=None):
		context = get_context(doc or self.todo())
		with patch("frappe.log_error"):
			return evaluate_condition(context, condition, "test-notification")

	def test_simple_conditions_still_work(self):
		self.assertTrue(self.evaluate('doc.status == "Open"'))
		self.assertTrue(self.evaluate("frappe.utils.flt(doc.description) > 100"))
		# A document with no saved version counts as changed.
		self.assertTrue(self.evaluate('doc.has_value_changed("status")'))

	def test_condition_cannot_write_data(self):
		# The audit's case: a Raven Admin wrote data through the condition.
		todo = self.todo()
		for condition in (
			'frappe.db.set_value("ToDo", doc.name, "description", "Changed")',
			'doc.db_set("description", "Changed")',
			'doc.get_doc_before_save().db_set("description", "Changed")',
		):
			self.assertFalse(self.evaluate(condition, todo))
		self.assertEqual(frappe.db.get_value("ToDo", todo.name, "description"), "500")

	def test_condition_cannot_read_the_database(self):
		self.assertFalse(self.evaluate('frappe.db.get_value("User", "Administrator", "name")'))

	def test_template_cannot_read_the_database(self):
		context = get_context(self.todo())
		self.assertEqual(
			frappe.render_template("{{ frappe.utils.flt(doc.description) }}", context), "500.0"
		)
		with self.assertRaises(UndefinedError):
			frappe.render_template("{{ frappe.db.sql('select 1') }}", context)

	def test_template_cannot_run_document_methods(self):
		todo = self.todo()
		with self.assertRaises(TypeError):
			frappe.render_template(
				"{{ doc.run_method('db_set', 'description', 'Changed') }}", get_context(todo)
			)
		self.assertEqual(frappe.db.get_value("ToDo", todo.name, "description"), "500")

	def test_child_rows_keep_read_only_methods(self):
		context = get_context(self.notification_on("ToDo"))
		template = "{{ doc.recipients[0].get_formatted('channel_type') }}"
		self.assertEqual(frappe.render_template(template, context), "Channel")

	def test_child_table_called_items_can_be_read(self):
		# "items" is also the name of a dict method. Dock is a core doctype with such a table.
		dock = frappe.new_doc("Dock")
		dock.append("items", {})
		dock.append("items", {})

		rendered = frappe.render_template(
			"{% for row in doc.items %}{{ row.idx }}{% endfor %}", get_context(dock)
		)
		self.assertEqual(rendered, "12")
		self.assertTrue(self.evaluate("doc.items[1].idx == 2", dock))

	def test_failing_condition_does_not_block_the_save(self):
		todo = self.todo()
		frappe.cache().hset(
			"raven_doc_notifications",
			"ToDo",
			[{"name": "broken", "send_alert_on": "New Document", "condition": "frappe.db.count('User')"}],
		)
		with patch("frappe.enqueue") as enqueue, patch("frappe.log_error") as log_error:
			run_document_notification(todo, "after_insert")
		enqueue.assert_not_called()
		log_error.assert_called_once()
		self.assertFalse(frappe.flags.raven_sending_notification)

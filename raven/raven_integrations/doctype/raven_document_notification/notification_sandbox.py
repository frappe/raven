# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The names a notification's condition and templates can use.

Raven Admins write these, and they are not System Managers.
So neither can write data, run database queries of their own or make network calls.
"""

import frappe
from frappe.utils import nowdate

try:
	from frappe.utils.safe_exec import expression_safe_globals
except ImportError:
	from frappe.utils.safe_exec import SAFE_DATA_UTILS

	# Leaves out the utils that write records or read files, as Frappe does for expressions.
	EXPRESSION_UTILS = {
		name: util
		for name, util in SAFE_DATA_UTILS.items()
		if name not in {"map_trackers", "parse_and_map_trackers_from_url", "get_image_thumbnail_uri"}
	}

	def expression_safe_globals():
		"""Frappe's data utils for expressions, copied so a template cannot change them for the next."""
		return frappe._dict(frappe=frappe._dict(utils=frappe._dict(EXPRESSION_UTILS)))


def get_context(doc):
	"""The names a condition, message or recipient template can use."""
	return {
		"doc": ReadOnlyDocument(doc),
		"nowdate": nowdate,
		# Hides the frappe Jinja gives every template, with its database and network helpers.
		"frappe": expression_safe_globals().get("frappe"),
	}


class ReadOnlyDocument:
	"""A document's values and its read-only methods.

	This is not a dict on purpose. On a dict, `doc.items` is the dict's own method.
	Many documents have a child table called "items", and templates read it as `doc.items`.
	"""

	def __init__(self, document):
		values = document.get_valid_dict()
		values["doctype"] = document.doctype
		for field in document.meta.get_table_fields():
			values[field.fieldname] = [ReadOnlyDocument(row) for row in document.get(field.fieldname) or []]
		# Conditions and templates cannot read names that start with "_", so these stay out of reach.
		self._values = values
		self._document = document

	def __getattr__(self, fieldname):
		"""The value of a field. Python calls this only for names that are not methods of this class."""
		if fieldname.startswith("_"):
			raise AttributeError(fieldname)
		return self._values.get(fieldname)

	def __getitem__(self, fieldname):
		return self._values[fieldname]

	def get(self, fieldname, default=None):
		return self._values.get(fieldname, default)

	def is_new(self):
		return self._document.is_new()

	def has_value_changed(self, fieldname):
		return self._document.has_value_changed(fieldname)

	def get_formatted(self, fieldname, *args, **kwargs):
		return self._document.get_formatted(fieldname, *args, **kwargs)

	def get_doc_before_save(self):
		before = self._document.get_doc_before_save()
		return ReadOnlyDocument(before) if before else None

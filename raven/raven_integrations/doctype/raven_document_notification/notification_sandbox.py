# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The names a notification's condition and templates can use.

Raven Admins write these, and they are not System Managers.
So neither can write data, read the database or make network calls.
"""

import frappe
from frappe.utils import nowdate
from frappe.utils.safe_exec import render_safe_globals

try:
	from frappe.utils.safe_exec import expression_safe_globals
except ImportError:
	# Utils that write records or read files. Frappe leaves them out of expressions too.
	EXCLUDED_UTILS = frozenset(
		{"map_trackers", "parse_and_map_trackers_from_url", "get_image_thumbnail_uri"}
	)

	def expression_safe_globals():
		"""frappe.utils without the excluded utils, as newer Frappe gives expressions."""
		utils = render_safe_globals().get("frappe").get("utils")
		safe_utils = {name: util for name, util in utils.items() if name not in EXCLUDED_UTILS}
		return frappe._dict(frappe=frappe._dict(utils=frappe._dict(safe_utils)))


def get_condition_context(doc):
	"""The names a condition can use."""
	return {**get_context(doc), "doc": ReadOnlyDocument(doc)}


def get_context(doc):
	"""The names a message or recipient template can use.

	Jinja's sandbox stops document writes, so the document is passed as is.
	"""
	return {
		"doc": doc,
		"nowdate": nowdate,
		# Hides the frappe Jinja gives every template, with its database and network helpers.
		"frappe": expression_safe_globals().get("frappe"),
	}


class ReadOnlyDocument(frappe._dict):
	"""A document's values and its read-only methods."""

	def __init__(self, document):
		super().__init__(document.as_dict())
		# Conditions cannot read names that start with "_", so this stays out of reach.
		object.__setattr__(self, "_document", document)

	def is_new(self):
		return self._document.is_new()

	def has_value_changed(self, fieldname):
		return self._document.has_value_changed(fieldname)

	def get_formatted(self, fieldname, *args, **kwargs):
		return self._document.get_formatted(fieldname, *args, **kwargs)

	def get_doc_before_save(self):
		before = self._document.get_doc_before_save()
		return ReadOnlyDocument(before) if before else None

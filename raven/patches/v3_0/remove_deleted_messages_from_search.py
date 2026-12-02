import sqlite3

import frappe
from frappe.search.sqlite_search import SQLiteSearchIndexMissingError

from raven.api.search import RavenSearch


def execute():
	"""Drop index rows of deleted messages, and of thread replies whose channel was deleted."""
	try:
		RavenSearch().remove_missing_messages()
	except SQLiteSearchIndexMissingError:
		# No index yet: the first build reads only existing messages.
		pass
	except sqlite3.Error:
		# A search index problem must not block migrate.
		frappe.log_error(title="Could not remove deleted messages from search")

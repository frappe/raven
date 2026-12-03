global_test_dependencies = ["User", "Raven User"]


def before_tests():
	"""Point Raven's search at a test index that is never built, so saving a message indexes nothing.

	A test's rollback can't undo writes to the SQLite index. Search tests build their own indexes.
	"""
	from raven.api.search import RavenSearch

	RavenSearch.INDEX_NAME = "test_raven_search.db"

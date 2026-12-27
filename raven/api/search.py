import json
import mimetypes
import sqlite3

import frappe
from frappe import _
from frappe.search.sqlite_search import SNIPPET_LENGTH, SQLiteSearch, SQLiteSearchIndexMissingError
from pypika import Case, Criterion, JoinType, Order

from raven.api.document_link import get_preview_data
from raven.api.raven_channel import get_channel_list

# The most rows one search request returns.
MAX_PAGE_SIZE = 100

# The most file extensions one request can filter by. The web app's groups add up to 52.
MAX_FILE_EXTENSIONS = 100

# Frappe v16+ deletes a document's old row before indexing it again; v15 only inserts.
INDEX_REPLACES_ROWS = int(frappe.__version__.split(".")[0]) >= 16

# Frappe v17+ indexes saved documents from a queue every 5 minutes. Raven queues only where each
# index sizes its own batch: Frappe's default of 30 per run would leave chat far behind.
INDEX_QUEUE = hasattr(SQLiteSearch, "INDEX_QUEUE_BATCH_SIZE")


class RavenSearch(SQLiteSearch):
	# Database file name
	INDEX_NAME = "raven_search.db"

	# Chat outruns Frappe's default of 30 per run; 5000 messages take about 4 seconds to index.
	INDEX_QUEUE_BATCH_SIZE = 5000

	# Define the search schema
	INDEX_SCHEMA = {
		"text_fields": ["title", "content", "preview_search_text"],
		"metadata_fields": [
			"channel_id",
			"owner",
			"creation",
			"parent_channel_id",
			"mentions",
			"is_thread",
			"is_thread_message",
			"is_pinned",
			"has_reactions",
			"liked_by",
			"channel_type",
			"is_direct_message",
			"message_type",
			"is_bot_message",
			"bot",
			"poll_id",
			"has_poll",
			"file_type",  # this won't be here when we have a child table for files
			"file_size",  # this won't be here when we have a child table for files
			"blurhash",  # this won't be here when we have a child table for files
			"file_thumbnail",  # this won't be here when we have a child table for files
			"thumbnail_width",  # this won't be here when we have a child table for files
			"thumbnail_height",  # this won't be here when we have a child table for files
			"internal_link",  # this won't be here when we have a child table for files
			"preview_data",
		],
		"tokenizer": "unicode61 remove_diacritics 2 tokenchars '-_'",
	}

	# Define which doctypes to index and their field mappings
	INDEXABLE_DOCTYPES = {
		"Raven Message": {
			"fields": [
				"content",
				"channel_id",
				"owner",
				"creation",
				"is_thread",
				"message_type",
				"is_bot_message",
				"bot",
				"poll_id",
				"file",
				"blurhash",
				"file_thumbnail",
				"thumbnail_width",
				"thumbnail_height",
				"link_doctype",
				"link_document",
				"message_reactions",
				"_liked_by",
			],
		}
	}

	def get_search_filters(self):
		"""Return permission filters for current user"""
		# Get channels accessible to current user
		channel_list = get_channel_list()
		channel_list = [channel.get("name") for channel in channel_list]

		if not channel_list:
			return {"parent_channel_id": []}  # No access

		return {"parent_channel_id": channel_list}

	def prepare_document(self, doc):
		"""Custom document preparation"""

		document = super().prepare_document(doc)
		if not document:
			return None

		channel_values = frappe.db.get_value(
			"Raven Channel", doc.channel_id, ["is_thread", "type", "is_direct_message"]
		)
		if not channel_values:
			# Channel not resolvable yet (e.g. message indexed mid-insert before its
			# channel is committed, or channel deleted). Skip indexing rather than
			# crashing the whole index update for this message.
			return None
		is_thread_channel, channel_type, is_direct_message = channel_values
		document["channel_type"] = channel_type
		document["is_direct_message"] = is_direct_message
		document["is_thread_message"] = is_thread_channel
		document["is_thread"] = (
			1 if frappe.db.exists("Raven Channel", {"name": doc.name, "is_thread": 1}) else 0
		)
		document["is_pinned"] = (
			1 if frappe.db.exists("Raven Pinned Messages", {"message_id": doc.name}) else 0
		)
		try:
			reactions = json.loads(doc.message_reactions) if doc.message_reactions else {}
		except (TypeError, ValueError):
			reactions = {}
		document["has_reactions"] = 1 if reactions else 0
		document["liked_by"] = doc.get("_liked_by") or ""
		document["has_poll"] = 1 if doc.poll_id else 0

		mentions = frappe.db.get_all("Raven Mention", {"parent": doc.name}, pluck="user")
		# "|"-separated for SQLite. Always set: a full document's mentions is its child table.
		document["mentions"] = "|" + "|".join(mentions) + "|" if mentions else ""
		if is_thread_channel:
			parent_channel_id = frappe.db.get_value("Raven Message", doc.channel_id, "channel_id")
			document["parent_channel_id"] = parent_channel_id
		else:
			document["parent_channel_id"] = doc.channel_id

		if (doc.message_type == "File" or doc.message_type == "Image") and doc.file:
			file_name = doc.file.split("/")[-1]
			file_type = mimetypes.guess_type(file_name)[0]
			if file_type:
				file_extension = mimetypes.guess_extension(file_type)
				document["file_type"] = file_extension.lstrip(".").upper() if file_extension else None
			else:
				document["file_type"] = None
			document["internal_link"] = doc.file
			document["title"] = doc.file.split("?")[0].split("/")[-1]
			document["file_size"] = (
				frappe.db.get_value("File", {"file_url": doc.file.split("?")[0]}, "file_size") or 0
			)  # TODO: store this on message itself
		return document

	def index_doc(self, doctype, name):
		"""Index a message. New ones wait for the queue where Frappe sizes it per index; edits, and
		every message on older Frappe, are indexed at once."""
		# Edits skip the queue, so text the sender removed leaves search at once.
		if INDEX_QUEUE and not frappe.db.get_value(doctype, name, "is_edited"):
			super().index_doc(doctype, name)
			return
		self.index_doc_now(doctype, name)

	def index_doc_now(self, doctype, name):
		"""Index a message at once, whatever the queue holds for it."""
		# Get the document
		doc = frappe.db.get_value(doctype, name, self.INDEXABLE_DOCTYPES[doctype]["fields"], as_dict=1)
		if not doc:
			return

		doc["doctype"] = doctype
		doc["name"] = name

		self.raise_if_not_indexed()
		document = self.prepare_document(doc)
		# Delete the old row when nothing replaces it, or when Frappe's insert won't (v15).
		# Without Frappe's row map each delete by doc_id scans the whole index, so v16+ skips this one.
		if not document or not INDEX_REPLACES_ROWS:
			self.remove_doc(doctype, name)
		if document:
			self._index_documents([document])
		if INDEX_QUEUE:
			# A queue run that read this message before this write would put its old version back.
			self.add_to_queue(f"{doctype}:{name}")

	def _process_content(self, content):
		"""Override _process_content since our content is already processed"""
		if not content:
			return ""
		return content

	def _correct_spelling(self, query: str, conditions: list[str], params: list) -> str:
		"""Swap each word that matches nothing this search can return for its closest word that does.

		Matching words stay, since the vocabulary has only words from the last index build.
		Every check runs within the search's filters, so hidden channels never decide a correction.
		"""
		where = " AND ".join(["search_fts MATCH ?", *conditions])
		sql = f"SELECT 1 FROM search_fts WHERE {where} LIMIT 1"

		def matches(word: str) -> bool:
			return bool(self.sql(sql, [self._prepare_fts_query(word), *params], read_only=True))

		words = []
		for word in query.split():
			if not matches(word):
				# The vocabulary is site-wide: a suggestion may exist only in hidden channels.
				word = next((similar for similar in self._find_similar_words(word) if matches(similar)), word)
			words.append(word)
		return " ".join(words)

	def remove_channel(self, channel_id: str):
		"""Remove every indexed message of a channel, its threads' replies included."""
		self.raise_if_not_indexed()
		self.sql(
			"DELETE FROM search_fts WHERE channel_id = ? OR parent_channel_id = ?",
			(channel_id, channel_id),
			commit=True,
		)

	def remove_missing_messages(self, batch_size: int = 500) -> int:
		"""Remove indexed rows whose message or channel has been deleted. Returns how many were removed."""
		self.raise_if_not_indexed()
		removed = 0
		last_rowid = 0

		while True:
			# rowid is the table's only key: paging and deleting by it never scans the index.
			rows = self.sql(
				"SELECT rowid, doc_id, parent_channel_id FROM search_fts WHERE rowid > ? ORDER BY rowid LIMIT ?",
				(last_rowid, batch_size),
				read_only=True,
			)
			if not rows:
				return removed
			last_rowid = rows[-1]["rowid"]

			names = [row["doc_id"].removeprefix("Raven Message:") for row in rows]
			parents = [row["parent_channel_id"] for row in rows]
			existing = set(frappe.get_all("Raven Message", filters={"name": ["in", names]}, pluck="name"))
			# A deleted channel's thread replies stay in MariaDB, so the message check alone keeps them.
			live = set(
				frappe.get_all(
					"Raven Channel", filters={"name": ["in", list(set(filter(None, parents)))]}, pluck="name"
				)
			)
			missing = [
				row["rowid"]
				for row, name, parent in zip(rows, names, parents, strict=True)
				if name not in existing or (parent and parent not in live)
			]
			if missing:
				self.sql(
					f"DELETE FROM search_fts WHERE rowid IN ({','.join('?' for _ in missing)})",
					missing,
					commit=True,
				)
				removed += len(missing)

	def _filter_conditions(self, filters: dict) -> tuple[list[str], list]:
		"""WHERE conditions (to be ANDed) and their params for the given filters."""
		conditions = []
		params = []

		for field, values in filters.items():
			if not values and isinstance(values, list):
				conditions.append("1=0")
				continue

			if not values:
				continue

			if isinstance(values, list) and len(values) == 2 and values[0] == "LIKE":
				like_values = values[1] if isinstance(values[1], list) else [values[1]]
				conditions.append("(" + " OR ".join(f"{field} LIKE ?" for _ in like_values) + ")")
				params.extend(f"%{like_val}%" for like_val in like_values)
			elif isinstance(values, list):
				conditions.append(f"{field} IN ({','.join('?' for _ in values)})")
				params.extend(values)
			else:
				conditions.append(f"{field} = ?")
				params.append(values)

		return conditions, params

	def _select_fields(self, highlight: bool) -> tuple[list[str], list]:
		"""A result row's columns and their params; highlighting marks the matched words."""
		fields, params = ["doc_id as id"], []
		for field in self.schema["text_fields"]:
			index = self._get_text_field_column_index(field)
			if highlight and field == "title":
				fields.append(f"highlight(search_fts, {index}, '<mark>', '</mark>') as title")
			elif highlight and field == "content":
				fields.append(f"snippet(search_fts, {index}, '<mark>', '</mark>', '...', ?) as content")
				params.append(SNIPPET_LENGTH)
			else:
				fields.append(field)

		# Frappe's search results call the owner "author"; the client reads that.
		fields += [
			"owner as author" if field == "owner" else field for field in self.schema["metadata_fields"]
		]
		return fields, params

	def get_page(
		self,
		query: str | None = None,
		filters: dict | None = None,
		limit: int = 20,
		cursor_creation: str | None = None,
		cursor_id: str | None = None,
	) -> list[dict]:
		"""One page of matches (or, without a query, of all messages), newest first.

		Pass the last row's creation and id as the cursor for the next page.
		"""
		if bool(cursor_creation) != bool(cursor_id):
			# Paging by creation alone skips rows that share a timestamp.
			frappe.throw(_("Pass both cursor_creation and cursor_id"), frappe.ValidationError)
		validate_filter_keys(filters or {})
		if not self.is_search_enabled():
			return []

		self.raise_if_not_indexed()

		# Permission filters win over a caller filter on the same field.
		conditions, params = self._filter_conditions({**(filters or {}), **self.get_search_filters()})
		# FTS5 reads NUL as the end of the query string.
		query = (query or "").replace("\x00", "").strip()
		select_fields, select_params = self._select_fields(highlight=bool(query))

		if query:
			# Corrected against the filters, not the cursor: pages agree while the index is unchanged.
			corrected = self._correct_spelling(query, conditions, params)
			conditions = ["search_fts MATCH ?", *conditions]
			params = [self._prepare_fts_query(corrected), *params]

		if cursor_creation:
			conditions.append("(creation < ? OR (creation = ? AND doc_id < ?))")
			params += [cursor_creation, cursor_creation, cursor_id]

		where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
		sql = f"""
			SELECT {", ".join(select_fields)}
			FROM search_fts
			{where_clause}
			ORDER BY creation DESC, doc_id DESC
			LIMIT ?
		"""
		page_size = max(1, min(int(limit), MAX_PAGE_SIZE))

		# Errors propagate: an empty page ends the client's paging, so a fault must not pass for one.
		rows = self.sql(sql, [*select_params, *params, page_size], read_only=True)
		return [dict(row) for row in rows]


def remove_channel_from_search(channel_id: str):
	"""Drop a channel's messages from search; they are deleted in bulk, skipping their own hooks."""
	# A savepoint rollback keeps this callback queued, with the channel still there.
	if frappe.db.exists("Raven Channel", channel_id):
		return
	try:
		RavenSearch().remove_channel(channel_id)
	except SQLiteSearchIndexMissingError:
		# No index built yet (fresh site, CI): nothing to remove.
		pass
	except sqlite3.Error:
		# A search index problem must not block deleting the channel.
		frappe.log_error(title=f"Could not remove channel {channel_id} from search")


def reindex_message_in_search(message_id: str):
	"""Refresh one message in search at once, after a write that skipped its hooks (frappe.db.set_value).

	Not queued: the root of a deleted thread, say, would otherwise still show as a thread.
	"""
	try:
		RavenSearch().index_doc_now("Raven Message", message_id)
	except SQLiteSearchIndexMissingError:
		# No index built yet (fresh site, CI): the first build reads the current value.
		pass
	except sqlite3.Error:
		# A search index problem must not fail the request that made the write.
		frappe.log_error(title=f"Could not refresh message {message_id} in search")


def validate_filter_keys(filters: dict):
	"""Throw unless every filter key is an indexed field.

	The keys are written into the SQL text as column names.
	Only the values are passed safely as parameters.
	So a key must never be anything other than a known column.
	"""
	allowed = set(RavenSearch.INDEX_SCHEMA["metadata_fields"])
	unknown = [str(key) for key in filters if key not in allowed]
	if unknown:
		frappe.throw(_("Invalid search filter: {0}").format(", ".join(unknown)), frappe.ValidationError)


@frappe.whitelist()
def sqlite_search(
	query: str | None = None,
	filters: str | None = None,
	limit: int = 20,
	cursor_creation: str | None = None,
	cursor_id: str | None = None,
):
	"""One page of indexed messages, newest first. Without a query, lists them."""
	parsed_filters: dict = json.loads(filters) if filters else {}

	if parsed_filters.pop("saved", None):
		parsed_filters["liked_by"] = ["LIKE", f'"{frappe.session.user}"']

	if parsed_filters.pop("mentions_me", None):
		parsed_filters["mentions"] = ["LIKE", f"|{frappe.session.user}|"]

	return RavenSearch().get_page(query, parsed_filters, limit, cursor_creation, cursor_id)


def channel_access_condition(perm_channel, perm_member, workspace_member, user):
	"""
	The access rule get_channel_list applies, as a WHERE condition for
	direct-DB search queries. DMs need channel membership. Everything else
	needs WORKSPACE membership — an Open channel is open to its workspace,
	not the whole site — plus channel membership when the channel is
	Private.

	Callers must LEFT join perm_member and workspace_member against the
	channel this condition checks. For thread messages that is the
	thread's PARENT channel — thread channels carry no workspace of their
	own.
	"""
	return ((perm_channel.is_direct_message == 1) & (perm_member.user_id == user)) | (
		(workspace_member.user == user)
		& ((perm_channel.type != "Private") | (perm_member.user_id == user))
	)


def get_file_extensions(file_type: list[str] | str | None) -> list[str]:
	"""
	The file extensions to filter by, from a list or its JSON.
	Letters and digits only, so that none of them works as a LIKE wildcard.
	"""
	extensions = frappe.parse_json(file_type) if isinstance(file_type, str) else file_type
	extensions = extensions or []
	is_valid = isinstance(extensions, list) and all(
		isinstance(extension, str) and extension.isalnum() for extension in extensions
	)
	if not is_valid or len(extensions) > MAX_FILE_EXTENSIONS:
		frappe.throw(_("Invalid search filter: {0}").format("file_type"), frappe.ValidationError)
	return extensions


@frappe.whitelist(methods=["GET"])
def get_channel_files(
	channel_id: str,
	search_text: str | None = None,
	limit: int = 20,
	cursor_creation: str | None = None,
	cursor_id: str | None = None,
	owner: str | None = None,
	file_type: list[str] | str | None = None,
):
	"""List a channel's File/Image messages straight from MariaDB.

	Not from the search index: a background queue updates it every ~5 minutes,
	so a just-uploaded file would be missing until then.

	Keyset pagination on (creation, name) DESC: pass the last row's creation and
	name to get the next page — stable when new messages arrive between pages.
	`search_text` is a filename LIKE (the field stores the file's path/URL).
	`file_type` is a list of file extensions, like "pdf". A file matches any one of them.
	"""
	# Same single-channel access check the message stream uses.
	if not frappe.has_permission(doctype="Raven Channel", doc=channel_id, ptype="read"):
		frappe.throw(_("You do not have permission to access this channel"), frappe.PermissionError)
	if bool(cursor_creation) != bool(cursor_id):
		# Paging by creation alone skips rows that share a timestamp.
		frappe.throw(_("Pass both cursor_creation and cursor_id"), frappe.ValidationError)

	message = frappe.qb.DocType("Raven Message")

	# Aliased to the shape the client already consumes (SearchResult): id,
	# internal_link, author. The filename and extension are derived on the
	# client from internal_link, the same way message attachments are — no
	# need to duplicate that here (file_type is not even a stored column).
	query = (
		frappe.qb.from_(message)
		.select(
			message.name.as_("id"),
			message.file.as_("internal_link"),
			message.message_type,
			message.file_size,
			message.file_thumbnail,
			message.thumbnail_width,
			message.thumbnail_height,
			message.owner.as_("author"),
			# A bot message is owned by the user the bot posts as. The client shows the bot.
			message.is_bot_message,
			message.bot,
			message.creation,
		)
		.where(message.channel_id == channel_id)
		.where(message.message_type.isin(["File", "Image"]))
		.orderby(message.creation, order=Order.desc)
		.orderby(message.name, order=Order.desc)
		.limit(max(1, min(int(limit), MAX_PAGE_SIZE)))
	)

	if search_text:
		query = query.where(message.file.like(f"%{search_text}%"))
	if owner:
		# A bot's message is stored under whoever triggered the bot, so leave those out.
		query = query.where((message.owner == owner) & (message.is_bot_message == 0))

	extensions = get_file_extensions(file_type)
	if extensions:
		# The link of a private file can end in "?fid=...", after the extension.
		query = query.where(
			Criterion.any(
				message.file.like(f"%.{extension}") | message.file.like(f"%.{extension}?%")
				for extension in extensions
			)
		)

	# Keyset cursor: rows strictly older than the cursor row. name breaks ties
	# on identical creation timestamps so no row is skipped or repeated.
	if cursor_creation:
		query = query.where(
			(message.creation < cursor_creation)
			| ((message.creation == cursor_creation) & (message.name < cursor_id))
		)

	return query.run(as_dict=True)


@frappe.whitelist()
def get_search_result(
	filter_type: str,
	search_text: str | None = None,
	from_user: str | None = None,
	in_channel: str | None = None,
	saved: bool = False,
	date: str | None = None,
	file_type: str | None = None,
	message_type: str | None = None,
	channel_type: str | None = None,
	my_channel_only: bool = False,
):
	# Define the necessary document types
	channel_member = frappe.qb.DocType("Raven Channel Member")
	channel = frappe.qb.DocType("Raven Channel")
	message = frappe.qb.DocType("Raven Message")
	file_doc = frappe.qb.DocType("File")
	workspace_member = frappe.qb.DocType("Raven Workspace Member")
	# For thread messages, access is decided by the thread's PARENT
	# channel — resolved via the root message (its name IS the thread
	# channel's name).
	thread_root = frappe.qb.DocType("Raven Message").as_("thread_root")
	perm_channel = frappe.qb.DocType("Raven Channel").as_("perm_channel")

	# File extension mappings
	file_extensions = {
		"pdf": "pdf",
		"doc": ["doc", "docx", "odt", "ott", "rtf", "txt", "dot", "dotx", "docm", "dotm", "pages"],
		"ppt": [
			"ppt",
			"pptx",
			"odp",
			"otp",
			"pps",
			"ppsx",
			"pot",
			"potx",
			"pptm",
			"ppsm",
			"potm",
			"ppam",
			"ppa",
			"key",
		],
		"xls": [
			"xls",
			"xlsx",
			"csv",
			"ods",
			"ots",
			"xlsb",
			"xlsm",
			"xlt",
			"xltx",
			"xltm",
			"xlam",
			"xla",
			"numbers",
		],
	}

	# Base query
	query = (
		frappe.qb.from_(message)
		.select(
			message.name,
			message.file,
			message.owner,
			message.creation,
			message.message_type,
			message.channel_id,
			message.text,
			message.content,
			channel.workspace,
		)
		.join(channel, JoinType.left)
		.on(message.channel_id == channel.name)
		.join(thread_root, JoinType.left)
		.on(thread_root.name == channel.name)
		.join(perm_channel, JoinType.left)
		.on(
			perm_channel.name
			== Case().when(channel.is_thread == 1, thread_root.channel_id).else_(channel.name)
		)
		.join(channel_member, JoinType.left)
		.on(
			(channel_member.channel_id == perm_channel.name)
			& (channel_member.user_id == frappe.session.user)
		)
		.join(workspace_member, JoinType.left)
		.on(
			(workspace_member.workspace == perm_channel.workspace)
			& (workspace_member.user == frappe.session.user)
		)
		.join(file_doc, JoinType.left)
		.on(message.name == file_doc.attached_to_name)
		.where(
			channel_access_condition(perm_channel, channel_member, workspace_member, frappe.session.user)
		)
	)

	if filter_type == "File":
		query = query.where(message.message_type != "Text" or message.message_type != "Poll").distinct()

	if filter_type == "Message":
		query = query.where(message.message_type == "Text").distinct()

	if filter_type == "Channel":
		query = (
			frappe.qb.from_(channel)
			.select(
				channel.name,
				channel.owner,
				channel.creation,
				channel.type,
				channel.channel_name,
				channel.channel_description,
				channel.is_archived,
			)
			.join(channel_member, JoinType.left)
			.on(
				(channel_member.channel_id == channel.name) & (channel_member.user_id == frappe.session.user)
			)
			.join(workspace_member, JoinType.left)
			.on(
				(workspace_member.workspace == channel.workspace)
				& (workspace_member.user == frappe.session.user)
			)
			.where(channel.is_direct_message == 0)
			# Thread channels carry no workspace and are not browsable channels.
			.where(channel.is_thread == 0)
			# Same rule as get_channel_list: a channel's name is only
			# visible to its workspace's members (its own members, when
			# private) — a Public channel of ANOTHER workspace leaked here.
			.where(
				(workspace_member.user == frappe.session.user)
				& ((channel.type != "Private") | (channel_member.user_id == frappe.session.user))
			)
			.distinct()
		)

	if search_text:
		if filter_type == "File":
			query = query.where(message.file.like("/private/files/%" + search_text + "%"))
		elif filter_type == "Message":
			query = query.where(message.content.like("%" + search_text + "%"))
		elif filter_type == "Channel":
			query = query.where(channel.channel_name.like("%" + search_text + "%"))

	if from_user:
		query = query.where(message.owner == from_user)

	if in_channel:
		query = query.where(message.channel_id == in_channel)

	if date:
		query = query.where(message.creation > date)

	if message_type:
		query = query.where(message.message_type == message_type)

	if filter_type == "File":
		if file_type:
			if file_type == "image":
				query = query.where(message.message_type == "Image")
			elif file_type == "pdf":
				query = query.where(file_doc.file_type == "pdf")
			else:
				# Get the list of extensions for the given file type
				extensions = file_extensions.get(file_type)
				if extensions:
					query = query.where((file_doc.file_type).isin(extensions))
		else:
			query = query.where(message.message_type.isin(["Image", "File"]))

	if channel_type:
		query = query.where(channel.type == channel_type)

	if my_channel_only == "true":
		query = query.where((channel.type == "Open") | (channel_member.user_id == frappe.session.user))

	if saved == "true":
		query = query.where(message._liked_by.like(f"%{frappe.session.user}%"))

	return query.limit(20).offset(0).run(as_dict=True)


@frappe.whitelist(methods=["GET"])
def search_links(
	search_text: str | None = None,
	channel_id: str | None = None,
	parent_channel_id: str | None = None,
	owner: str | None = None,
	channel_type: str | None = None,
	is_direct_message: int | None = None,
	is_thread_message: int | None = None,
	is_pinned: int | None = None,
	is_bot_message: int | None = None,
	bot: str | None = None,
	mentions: str | None = None,
	mentions_me: int | None = None,
	saved: int | None = None,
	has_reactions: int | None = None,
	providers: str | None = None,
	start_after: int = 0,
	limit: int = 20,
):
	"""
	Search through message links, with their stored previews when the
	pipeline has one. Based on the Raven Message Links child table, so a
	link is searchable the moment its message is saved — including links
	that never get preview docs (meeting links, Raven's own links).
	`providers` is a JSON list of provider names (the child rows carry the
	provider, precomputed at message save).
	"""

	user = frappe.session.user

	link_preview = frappe.qb.DocType("Raven Link Preview")
	msg_link = frappe.qb.DocType("Raven Message Links")
	message = frappe.qb.DocType("Raven Message")
	channel = frappe.qb.DocType("Raven Channel")
	channel_member = frappe.qb.DocType("Raven Channel Member")
	workspace_member = frappe.qb.DocType("Raven Workspace Member")
	# For thread messages, the parent channel of the THREAD CHANNEL is resolved via the Raven Message whose name == thread channel name.
	thread_root = frappe.qb.DocType("Raven Message").as_("thread_root")
	# The channel that DECIDES access: the thread's parent for thread
	# messages (thread channels carry no workspace), the channel itself
	# otherwise.
	perm_channel = frappe.qb.DocType("Raven Channel").as_("perm_channel")

	query = (
		frappe.qb.from_(msg_link)
		# The join contract: child rows store the normalized url, preview
		# docs are keyed by it. (The old join matched the raw url against
		# the preview doc's hash NAME, which never matched Layer-2 docs.)
		.left_join(link_preview)
		.on(link_preview.url == msg_link.normalized_url)
		.inner_join(message)
		.on((message.name == msg_link.parent) & (msg_link.parenttype == "Raven Message"))
		.inner_join(channel)
		.on(channel.name == message.channel_id)
		.left_join(thread_root)
		.on(thread_root.name == channel.name)
		.left_join(perm_channel)
		.on(
			perm_channel.name
			== Case().when(channel.is_thread == 1, thread_root.channel_id).else_(channel.name)
		)
		.left_join(channel_member)
		.on((channel_member.channel_id == perm_channel.name) & (channel_member.user_id == user))
		.left_join(workspace_member)
		.on((workspace_member.workspace == perm_channel.workspace) & (workspace_member.user == user))
		.select(
			message.name.as_("id"),
			message.channel_id,
			message.creation,
			message.owner.as_("author"),
			message.is_bot_message,
			message.bot,
			message.content,
			channel.is_direct_message,
			channel.is_thread,
			channel.type.as_("channel_type"),
			thread_root.channel_id.as_("parent_channel_id"),
			# The raw link, exactly as written in the message.
			msg_link.url.as_("url"),
			msg_link.provider,
			link_preview.title,
			link_preview.description,
			link_preview.image,
			link_preview.site_name,
		)
		# Same rule as get_channel_list. The old "Open OR member" clause
		# leaked Open channels of workspaces the user is not a member of.
		.where(channel_access_condition(perm_channel, channel_member, workspace_member, user))
		.distinct()
	)

	if search_text:
		like = f"%{search_text}%"
		query = query.where(
			(link_preview.title.like(like))
			| (link_preview.description.like(like))
			| (link_preview.site_name.like(like))
			# Links without a fetched preview are still findable by URL.
			| (msg_link.url.like(like))
		)

	if providers:
		provider_list = json.loads(providers) if isinstance(providers, str) else providers
		if provider_list:
			query = query.where(msg_link.provider.isin(provider_list))

	if channel_id:
		query = query.where(message.channel_id == channel_id)

	if parent_channel_id:
		# If message is in a thread channel use thread_root.channel_id, else message.channel_id
		resolved_parent = (
			Case().when(channel.is_thread == 1, thread_root.channel_id).else_(message.channel_id)
		)
		query = query.where(resolved_parent == parent_channel_id)

	if owner:
		query = query.where(message.owner == owner)

	if channel_type:
		query = query.where(channel.type == channel_type)

	if is_direct_message is not None:
		query = query.where(channel.is_direct_message == int(is_direct_message))

	if is_thread_message is not None:
		query = query.where(channel.is_thread == int(is_thread_message))

	if is_bot_message is not None:
		query = query.where(message.is_bot_message == int(is_bot_message))

	if bot:
		query = query.where(message.bot == bot)

	if is_pinned:
		pinned = frappe.qb.DocType("Raven Pinned Messages")
		query = query.where(
			frappe.qb.from_(pinned).select(pinned.name).where(pinned.message_id == message.name).exists()
		)

	if mentions_me:
		mention = frappe.qb.DocType("Raven Mention")
		query = query.where(
			frappe.qb.from_(mention)
			.select(mention.name)
			.where((mention.parent == message.name) & (mention.user == user))
			.exists()
		)
	elif mentions:
		mention = frappe.qb.DocType("Raven Mention")
		query = query.where(
			frappe.qb.from_(mention)
			.select(mention.name)
			.where((mention.parent == message.name) & (mention.user == mentions))
			.exists()
		)

	if saved:
		query = query.where(message._liked_by.like(f'%"{user}"%'))

	if has_reactions:
		query = query.where(message.message_reactions.notnull() & (message.message_reactions != "{}"))

	query = (
		query.orderby(message.creation, order=Order.desc).limit(int(limit)).offset(int(start_after))
	)

	results = query.run(as_dict=True)

	# Rows with no title are links whose preview has not been fetched (or
	# never will be — meeting links, Raven's own links). The client shows
	# the raw URL for those.

	return results

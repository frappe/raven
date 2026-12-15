import math

import frappe
from frappe import _
from frappe.query_builder import Case, JoinType, Order
from frappe.query_builder.functions import Coalesce, Count
from frappe.utils import cint

from raven.api.chat_stream import message_columns
from raven.api.location import location_link_html, maps_url, sane_location, sane_number
from raven.api.raven_channel import create_direct_message_channel, get_peer_user_id_from_dm_users
from raven.api.search import channel_access_condition
from raven.utils import desk_has_raven_icon, get_channel_member


@frappe.whitelist(methods=["POST"])
def send_message(
	channel_id: str,
	text: str,
	is_reply: bool = False,
	linked_message: str | None = None,
	json_content: dict | str | None = None,
	send_silently: bool = False,
):
	"""Send a text message to a channel, DM or thread.

	`text` is HTML. Set `is_reply` and `linked_message` to quote a message.
	`send_silently` sends no notifications.
	"""
	if is_reply:
		doc = frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": channel_id,
				"text": text,
				"message_type": "Text",
				"is_reply": is_reply,
				"linked_message": linked_message,
				"json": json_content,
			}
		)
	else:
		doc = frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": channel_id,
				"text": text,
				"message_type": "Text",
				"json": json_content,
			}
		)

	if send_silently:
		doc.flags.send_silently = True

	doc.insert()
	return doc


IMAGE_EXTENSIONS = {"jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "ico", "heic", "heif"}

# Mirror of AUDIO_EXTENSIONS in apps/web/src/utils/attachmentPreview.ts — keep in sync.
AUDIO_EXTENSIONS = {"mp3", "wav", "ogg", "oga", "m4a", "aac", "flac", "opus", "weba"}

# The client caps recordings at 600 s; headroom covers the time it takes to stop.
_MAX_AUDIO_SECONDS = 660
_MAX_WAVEFORM_BARS = 64

# Inline-image display caps (mirror the web client's reserved box). The stored
# aspect ratio is what prevents reflow; the absolute thumbnail size only needs
# to be reasonable. The client mirrors these values for its optimistic
# placeholder (optimisticImageThumbnail in messageSender.ts) — keep in sync.
_IMAGE_THUMBNAIL_MAX_WIDTH = 480
_IMAGE_THUMBNAIL_MAX_HEIGHT = 384  # = the client's max-h-96, shared with videos


def _sane_dimension(value) -> int | None:
	"""A plausible pixel dimension from an untrusted client, or None."""
	try:
		number = int(value)
	except (TypeError, ValueError):
		return None
	return number if 0 < number <= 10000 else None


def _file_extension(file_url: str) -> str:
	return file_url.rsplit(".", 1)[-1].split("?")[0].lower() if "." in file_url else ""


def _is_audio(file_url: str) -> bool:
	return _file_extension(file_url) in AUDIO_EXTENSIONS


def _sane_duration(value) -> float | None:
	"""A plausible voice note length in seconds from an untrusted client, or None."""
	number = sane_number(value)
	return number if number is not None and 0 < number <= _MAX_AUDIO_SECONDS else None


def _sane_waveform(value) -> list[int] | None:
	"""Bar heights clamped to 0-100 and capped in count; non-numeric bars are dropped."""
	if not isinstance(value, list):
		return None
	bars = []
	for bar in value[:_MAX_WAVEFORM_BARS]:
		if isinstance(bar, bool) or not isinstance(bar, (int, float)) or not math.isfinite(bar):
			continue
		bars.append(min(100, max(0, round(bar))))
	return bars


_JSON_PAYLOAD_TYPES = ("Voice", "Location", "Contact")


def _attachment_url(file: dict | str) -> str:
	return file["file_url"] if isinstance(file, dict) else file


def _attachment_size(file: dict | str) -> int:
	return (file.get("file_size") if isinstance(file, dict) else None) or 0


def _file_message_type(file_url: str) -> str:
	return "Image" if _file_extension(file_url) in IMAGE_EXTENSIONS else "File"


def _set_image_dimensions(doc):
	"""
	Measure an already-uploaded image and store its intrinsic dimensions plus a
	display thumbnail size, so the client can reserve the exact box before the
	image loads — no layout shift / scroll jump on render.

	Best-effort: anything PIL can't measure (SVG, unreadable upload) is skipped
	silently and the client falls back to a default box.
	"""
	from frappe.core.doctype.file.utils import get_local_image
	from PIL import ImageOps

	try:
		image, _filename, _extn = get_local_image(doc.file)
		# Honour EXIF orientation. Phone photos are often stored rotated with an
		# orientation tag; the browser auto-orients on display, so the box we
		# reserve must use the *displayed* size, not the raw stored size —
		# otherwise a portrait photo reserves a landscape box and reflows on load.
		# In-memory only: we don't rewrite the file (browsers honour the tag).
		image = ImageOps.exif_transpose(image)
		width, height = image.size
	except Exception:
		return

	if not width or not height:
		return

	doc.image_width = width
	doc.image_height = height

	if width > height:
		thumbnail_width = min(width, _IMAGE_THUMBNAIL_MAX_WIDTH)
		thumbnail_height = int(height * thumbnail_width / width)
	else:
		thumbnail_height = min(height, _IMAGE_THUMBNAIL_MAX_HEIGHT)
		thumbnail_width = int(width * thumbnail_height / height)

	doc.thumbnail_width = thumbnail_width
	doc.thumbnail_height = thumbnail_height


def _get_existing_batch(client_id: str):
	"""
	The messages already created for a client_id (= message_batch_id), oldest first,
	or None. This is the idempotency lookup: it runs on every send, so message_batch_id
	is indexed (search_index on the field).
	"""
	names = frappe.get_all(
		"Raven Message",
		filters={"message_batch_id": client_id},
		order_by="creation asc",
		pluck="name",
	)
	return [frappe.get_doc("Raven Message", name) for name in names] if names else None


def _create_batch(channel_id: str, batch_id: str | None, specs: list[dict], send_silently: bool):
	"""Insert the batch's messages in order (attachments first, then text)."""
	created = []
	last_index = len(specs) - 1
	for index, spec in enumerate(specs):
		doc = frappe.get_doc(
			{
				"doctype": "Raven Message",
				"channel_id": channel_id,
				"message_batch_id": batch_id,
				**spec,
			}
		)
		# Measure images so the client reserves the exact box (no layout shift).
		if doc.message_type == "Image" and doc.file:
			_set_image_dimensions(doc)
		if send_silently:
			doc.flags.send_silently = True
		# Only the last (newest) message updates the channel's last-message summary;
		# the rest skip that write to avoid redundant contention on the channel row.
		if index < last_index:
			doc.flags.skip_channel_summary = True
		doc.insert()
		created.append(doc)

	return created


def _create_batch_idempotent(
	channel_id: str, client_id: str, specs: list[dict], send_silently: bool
):
	"""
	Create the batch at most once for a given client_id, so a retried send can't
	duplicate. A retry (auto-retry on reconnect, or a lost ack) is sequential with
	the attempt it repeats, and the batch is atomic (all-or-none) — so a committed
	send is found here and returned as-is instead of being created again.

	No lock: the only gap is two clients retrying the SAME send within the few-ms
	commit window (e.g. two tabs rehydrating one outbox at the exact same instant).
	That's rare enough that a lock — and the worker it would block — isn't worth it.
	"""
	existing = _get_existing_batch(client_id)
	if existing:
		return existing

	return _create_batch(channel_id, client_id, specs, send_silently)


def validate_files_uploaded_by_user(file_urls: list[str], user: str | None = None):
	"""Throw unless `user` (default: the current user) uploaded every one of these files.

	Without this, a user could send someone else's private file. On insert,
	older Frappe versions attach any unattached File with that URL to the
	new message.
	"""
	if not file_urls:
		return
	uploaded = frappe.get_all(
		"File",
		filters={"file_url": ["in", file_urls], "owner": user or frappe.session.user},
		pluck="file_url",
	)
	if set(file_urls) - set(uploaded):
		frappe.throw(_("You can only send files that you uploaded."), frappe.PermissionError)


def message_has_body(content: str | None) -> bool:
	"""Whether HTML content has anything to show: text, a custom emoji or a GIF.

	A custom emoji or a GIF is an <img> with no text, so strip_html_tags leaves it
	empty. Standard emojis are unicode text and already count as text.
	"""
	content = content or ""
	has_text = bool(frappe.utils.strip_html_tags(content).strip())
	return has_text or 'data-type="customEmoji"' in content or 'data-type="gif"' in content


@frappe.whitelist(methods=["POST"])
def send_message_with_attachments(
	channel_id: str,
	content: str | None = None,
	files: list[dict] | str | None = None,
	client_id: str | None = None,
	is_reply: bool = False,
	linked_message: str | None = None,
	send_silently: bool = False,
	link_doctype: str | None = None,
	link_document: str | int | None = None,
	location: dict | str | None = None,
	contact: dict | str | None = None,
):
	"""
	v3 composer send. Creates one message per (already-uploaded) file first —
	attachments render above the text — then the text message, all stamped with the
	same message_batch_id when the send produces more than one message. Runs in a
	single request transaction, so the batch is all-or-nothing.

	`files` is a list of `{"file_url", "file_size"}` for the already-uploaded
	attachments — the size is denormalized onto each message so the client can show
	it without a File lookup. (A bare URL string per file is also tolerated.)
	Videos may also carry `width`/`height`, measured by the client's browser at
	attach time — stored so the message reserves its display box up front.
	A voice note's file carries `voice: {"duration", "waveform"}`, measured by the
	client when it recorded the clip; it becomes a `Voice` message with that payload
	in `json`. Unusable metadata sends the audio as a plain file.

	`location` is one point (`{"latitude", "longitude"}`) and must be the whole send:
	no content, no linked document, and at most one file — the pre-rendered map
	snapshot, which must be an image and lands in `file` / `file_size`. `maps`
	(`"apple"` or `"google"`) only picks the link stored in `text` for clients that
	can't draw the card; it is not kept in `json`.

	`contact` is one contact card (`{"name", "phones", "emails"}`) and must be the
	whole send: no content, no linked document, and at most one file — the contact
	photo, which must be an image and lands in `file` / `file_size`. The sanitized
	payload is stored in `json`; `text` carries plain lines for clients that can't
	draw the card.

	`send_silently` suppresses notifications for the whole batch (the flag is set on
	every message before insert).

	Returns the created messages in order. The client replaces its optimistic
	placeholders with whichever arrives first: this response or the realtime
	broadcast (sent after commit).

	`client_id` is a client-generated id used as the batch id AND the idempotency
	key: a retried send (same client_id) returns the already-created messages
	instead of duplicating them. It is not persisted beyond the batch id.
	"""
	if isinstance(files, str):
		files = frappe.parse_json(files)
	if isinstance(location, str):
		location = frappe.parse_json(location)
	if isinstance(contact, str):
		contact = frappe.parse_json(contact)

	return create_message_batch(
		channel_id,
		content,
		files,
		client_id=client_id,
		linked_message=linked_message if is_reply else None,
		send_silently=send_silently,
		link_doctype=link_doctype,
		link_document=link_document,
		location=location,
		contact=contact,
	)


def create_message_batch(
	channel_id: str,
	content: str | None,
	files: list[dict] | None,
	client_id: str | None = None,
	linked_message: str | None = None,
	send_silently: bool = False,
	link_doctype: str | None = None,
	link_document: str | int | None = None,
	location: dict | None = None,
	contact: dict | None = None,
):
	"""The send itself, shared by the composer endpoint and scheduled delivery.
	A set `linked_message` makes the batch a reply. A `location` or a `contact` is sent on its own."""
	files = files or []
	content = content or ""
	has_body = message_has_body(content)

	has_linked_document = bool(link_doctype and link_document)

	if location is not None and contact is not None:
		frappe.throw(_("A contact can't be sent with other content"))
	if location is not None:
		snapshot = files[0] if files else None
		if (
			has_body
			or len(files) > 1
			or has_linked_document
			or (snapshot and _file_message_type(_attachment_url(snapshot)) != "Image")
		):
			frappe.throw(_("A location can't be sent with other content"))
		clean_location = sane_location(location)
		if not clean_location:
			frappe.throw(_("Invalid location"))
	elif contact is not None:
		photo = files[0] if files else None
		if (
			has_body
			or len(files) > 1
			or has_linked_document
			or (photo and _file_message_type(_attachment_url(photo)) != "Image")
		):
			frappe.throw(_("A contact can't be sent with other content"))
	elif not has_body and not files and not has_linked_document:
		frappe.throw(_("Cannot send an empty message"))

	validate_files_uploaded_by_user([_attachment_url(f) for f in files])

	# Every message from a send carries the client_id as its batch id: it groups
	# multi-message sends in the UI AND lets the client match the realtime echo of
	# each member back to its optimistic placeholder. A unique client_id per send
	# means single messages are never falsely grouped (the renderer groups 2+ only).
	batch_id = client_id

	# Ordered message specs: attachments first (they render above the caption),
	# then the text. Each file carries its url + size (size is read straight from
	# the client's upload response, so no per-file File lookup is needed here).
	specs = []
	if location is not None:
		location_spec = {
			"message_type": "Location",
			"json": clean_location,
			"text": location_link_html(maps_url(clean_location, location.get("maps"))),
		}
		if files:
			location_spec["file"] = _attachment_url(files[0])
			location_spec["file_size"] = _attachment_size(files[0])
		specs.append(location_spec)
	elif contact is not None:
		# The doctype cleans the contact and derives its text on insert.
		contact_spec = {"message_type": "Contact", "json": contact}
		if files:
			contact_spec["file"] = _attachment_url(files[0])
			contact_spec["file_size"] = _attachment_size(files[0])
		specs.append(contact_spec)
	# A location's snapshot or a contact's photo rides on the message itself.
	attachment_files = files if location is None and contact is None else []
	for f in attachment_files:
		file_url = _attachment_url(f)
		file_size = _attachment_size(f)
		spec = {
			"message_type": _file_message_type(file_url),
			"file": file_url,
			"file_size": file_size or 0,
		}
		# Video dimensions, measured by the CLIENT (the browser reads them from
		# the container header at attach time — the server has no video
		# decoder). Stored so the message can reserve its box before the player
		# loads. Images are skipped on purpose: the server measures those
		# itself below and stays authoritative. Cosmetic data from an untrusted
		# client, so clamp to plausible values.
		if spec["message_type"] == "File" and isinstance(f, dict):
			width = _sane_dimension(f.get("width"))
			height = _sane_dimension(f.get("height"))
			if width and height:
				spec["thumbnail_width"] = width
				spec["thumbnail_height"] = height
		# A voice note. Unusable metadata sends it as a plain file, never fails the send.
		voice = f.get("voice") if isinstance(f, dict) else None
		if spec["message_type"] == "File" and isinstance(voice, dict) and _is_audio(file_url):
			duration = _sane_duration(voice.get("duration"))
			if duration:
				spec["message_type"] = "Voice"
				spec["json"] = {"duration": duration, "waveform": _sane_waveform(voice.get("waveform")) or []}
		specs.append(spec)
	# A document-only send has no text and no files — it still needs one message
	# to carry the link, so an empty Text message hosts it (the card IS the content).
	if has_body or (has_linked_document and not files):
		specs.append({"message_type": "Text", "text": content})

	# The reply attaches to the LAST message of the batch — the caption when there
	# is text, otherwise the final attachment. (A files-only reply must still carry
	# the reply)
	if linked_message and specs:
		specs[-1]["is_reply"] = True
		specs[-1]["linked_message"] = linked_message

	# A linked document rides the same anchor as the reply: the last message of the
	# batch (the caption when there's text), so the card renders under the text.
	if has_linked_document and specs:
		specs[-1]["link_doctype"] = link_doctype
		specs[-1]["link_document"] = link_document

	# Without a client_id there's no idempotency key — just create.
	if not client_id:
		return _create_batch(channel_id, batch_id, specs, send_silently)

	return _create_batch_idempotent(channel_id, client_id, specs, send_silently)


@frappe.whitelist(methods=["POST"])
def delete_messages(message_ids: list[str]):
	"""
	Bulk delete messages since messages can be grouped in the UI
	"""
	# Sort ascending so we delete oldest first: the newest message is the one most likely to
	# be the channel's last message, so deleting it LAST means the channel summary is recomputed
	# only once (and lands on the correct pre-batch message). Every member except that last one
	# skips the channel-summary recompute/event — so the unread-count event is broadcast once
	# instead of once per deleted message. (The per-message message_deleted + search removal
	# still fire for each.)
	messages = frappe.get_all(
		"Raven Message", filters={"name": ["in", message_ids]}, order_by="creation asc", pluck="name"
	)
	for index, message_id in enumerate(messages):
		doc = frappe.get_doc("Raven Message", message_id)
		if index < len(messages) - 1:
			doc.flags.skip_channel_summary = True
		doc.delete(delete_permanently=True)


@frappe.whitelist(methods=["GET"])
def get_message_batch(message_id: str):
	"""
	Get a message together with every message sent in the same batch
	(same message_batch_id — e.g. several files plus a caption sent at once).

	Returns rows with the same columns the chat stream sends, oldest first —
	no get_doc, so the mentions/links child tables are never loaded. A
	message with no batch id comes back as a list of one, so callers don't
	need a separate path.

	Why it exists: the thread header shows the thread's root message. When
	that root is one member of a batch, showing just the one doc loses the
	rest of what was sent — the client uses this to show the whole batch.
	"""
	anchor = frappe.db.get_value(
		"Raven Message", message_id, ["channel_id", "message_batch_id"], as_dict=True
	)
	if not anchor:
		frappe.throw(_("Message not found"), frappe.DoesNotExistError)

	# Message access = channel access, and batch members always share one
	# channel — so one channel check covers everything returned below.
	if not frappe.has_permission(doctype="Raven Channel", doc=anchor.channel_id, ptype="read"):
		frappe.throw(_("You don't have permission to view this message"), frappe.PermissionError)

	message = frappe.qb.DocType("Raven Message")
	query = frappe.qb.from_(message).select(*message_columns(message))
	if anchor.message_batch_id:
		query = query.where(
			(message.channel_id == anchor.channel_id)
			& (message.message_batch_id == anchor.message_batch_id)
		)
	else:
		query = query.where(message.name == message_id)
	return query.orderby(message.creation, order=Order.asc).run(as_dict=True)


@frappe.whitelist()
def fetch_recent_files(channel_id: str):
	"""
	Fetches recently sent files in a channel
	Check if the user has permission to view the channel
	"""
	if not frappe.has_permission("Raven Channel", doc=channel_id):
		frappe.throw(_("You don't have permission to view this channel"), frappe.PermissionError)
	files = frappe.db.get_all(
		"Raven Message",
		filters={"channel_id": channel_id, "message_type": ["in", ["Image", "File"]]},
		fields=["name", "file", "owner", "creation", "message_type"],
		order_by="creation desc",
		limit_page_length=10,
	)

	return files


@frappe.whitelist()
def save_message(message_id: str, add: str | bool = False):
	"""
	Save the message as a bookmark
	"""
	# no need to check if arg add is string, as Yes is being passed, which is what is expected by toggle_like
	if isinstance(add, bool):
		add = "Yes" if add else "No"

	if not frappe.has_permission(doctype="Raven Message", doc=message_id, ptype="read"):
		frappe.throw(_("You don't have permission to save this message"), frappe.PermissionError)

	from frappe.desk.like import toggle_like

	toggle_like("Raven Message", message_id, add)

	liked_by, channel_id = frappe.db.get_value(
		"Raven Message", message_id, ["_liked_by", "channel_id"]
	)

	frappe.publish_realtime(
		"message_saved",
		{
			"channel_id": channel_id,
			"message_id": message_id,
			"liked_by": liked_by,
		},
		user=frappe.session.user,
	)

	return "message saved"


@frappe.whitelist()
def get_pinned_messages(channel_id: str):
	"""Pinned messages of a channel."""

	# check if the user has permission to view the channel
	frappe.has_permission("Raven Channel", doc=channel_id, ptype="read", throw=True)

	pinnedMessagesString = frappe.db.get_value("Raven Channel", channel_id, "pinned_messages_string")
	pinnedMessages = pinnedMessagesString.split("\n") if pinnedMessagesString else []

	return frappe.db.get_all(
		"Raven Message",
		filters={"name": ["in", pinnedMessages]},
		fields=[
			"name",
			"owner",
			"creation",
			"bot",
			"text",
			"json",
			"file",
			"message_type",
			"message_reactions",
			"_liked_by",
			"channel_id",
			"thumbnail_width",
			"thumbnail_height",
			"file_thumbnail",
			"link_doctype",
			"link_document",
			"replied_message_details",
			"hide_link_preview",
			"is_bot_message",
			"content",
			"is_edited",
			"is_thread",
			"is_forwarded",
		],
		order_by="creation desc",
	)


@frappe.whitelist()
def get_saved_messages(
	limit: int | None = None, start: int = 0, search: str | None = None, channel_id: str | None = None
):
	"""
	Messages liked (saved) by the user, permission-filtered.

	All params optional — legacy callers (v2) pass none and get the full list in
	creation ASC. The Later page paginates: `limit`/`start` window, newest first,
	server-side `search` (message text) and `channel_id` filter — thread replies
	match their PARENT channel (a thread channel is named after its root message).
	"""

	raven_message = frappe.qb.DocType("Raven Message")
	raven_channel = frappe.qb.DocType("Raven Channel")
	raven_channel_member = frappe.qb.DocType("Raven Channel Member")
	root_message = frappe.qb.DocType("Raven Message").as_("root_message")

	# Thread replies resolve to the root message's channel; others are their own parent.
	parent_channel = (
		Case()
		.when(raven_channel.is_thread == 1, root_message.channel_id)
		.else_(raven_message.channel_id)
	)

	query = (
		frappe.qb.from_(raven_message)
		.join(raven_channel, JoinType.left)
		.on(raven_message.channel_id == raven_channel.name)
		.join(raven_channel_member, JoinType.left)
		.on(
			(raven_channel.name == raven_channel_member.channel_id)
			& (raven_channel_member.user_id == frappe.session.user)
		)
		.join(root_message, JoinType.left)
		.on(root_message.name == raven_message.channel_id)
		.select(
			raven_message.name,
			raven_message.owner,
			raven_message.creation,
			raven_message.text,
			raven_message.json,
			raven_message.content,
			raven_message.channel_id,
			raven_message.file,
			raven_message.message_type,
			raven_message.message_reactions,
			raven_message._liked_by,
			raven_channel.workspace,
			raven_channel.is_thread,
			raven_message.thumbnail_width,
			raven_message.thumbnail_height,
			raven_message.is_bot_message,
			raven_message.bot,
			raven_message.hide_link_preview,
			parent_channel.as_("parent_channel_id"),
		)
		# _liked_by is a JSON array of quoted user ids — quoting the pattern stops
		# one user id matching inside another (ravi@… inside gauravi@…).
		.where(raven_message._liked_by.like(f'%"{frappe.session.user}"%'))
		# Membership is folded into the JOIN ON (one row per message, no DISTINCT
		# needed) — the join only yields the current user's own membership row.
		.where(
			(raven_channel.type.isin(["Open", "Public"])) | (raven_channel_member.user_id.isnotnull())
		)
	)

	if search:
		query = query.where(raven_message.text.like(f"%{search}%"))
	if channel_id:
		query = query.where(parent_channel == channel_id)

	if limit:
		# Paged mode reads newest-first; the legacy full fetch keeps its ASC order.
		query = (
			query.orderby(raven_message.creation, order=Order.desc).limit(cint(limit)).offset(cint(start))
		)
	else:
		query = query.orderby(raven_message.creation, order=Order.asc)

	return query.run(as_dict=True)


@frappe.whitelist()
def get_unread_count_for_channels():
	"""
	Fetch all channels where the user has unread messages > 0
	"""

	channel = frappe.qb.DocType("Raven Channel")
	channel_member = frappe.qb.DocType("Raven Channel Member")
	message = frappe.qb.DocType("Raven Message")
	query = (
		frappe.qb.from_(channel)
		.left_join(channel_member)
		.on(
			(channel.name == channel_member.channel_id) & (channel_member.user_id == frappe.session.user)
		)
		.where(channel_member.user_id == frappe.session.user)
		.where(channel.is_archived == 0)
		.where(channel.is_thread == 0)
		.where(message.message_type != "System")
		.where(
			message.creation > Coalesce(channel_member.last_visit, "2000-11-11")
		)  # Only count messages after the last visit for performance
		.where(message.owner != frappe.session.user)
		.left_join(message)
		.on(channel.name == message.channel_id)
	)

	channels_query = (
		query.select(
			channel.name,
			channel.is_direct_message,
			# Count a batch (a multi-part send sharing message_batch_id — e.g. several files)
			# as ONE unread; un-batched messages fall back to their unique name.
			Count(Coalesce(message.message_batch_id, message.name)).distinct().as_("unread_count"),
		)
		.groupby(channel.name, channel.is_direct_message)
		.run(as_dict=True)
	)

	return channels_query


@frappe.whitelist()
def get_unread_count_for_channel(channel_id: str):
	"""
	Deprecated - not used in v3
	"""
	channel_member = get_channel_member(channel_id=channel_id)
	if channel_member:
		last_timestamp = frappe.get_cached_value(
			"Raven Channel Member", channel_member["name"], "last_visit"
		)

		return frappe.db.count(
			"Raven Message",
			filters={
				"channel_id": channel_id,
				"creation": (">", last_timestamp),
				"message_type": ["!=", "System"],
				"owner": ["!=", frappe.session.user],
			},
		)
	else:
		if frappe.get_cached_value("Raven Channel", channel_id, "type") == "Open":
			return frappe.db.count(
				"Raven Message",
				filters={
					"channel_id": channel_id,
					"message_type": ["!=", "System"],
					"owner": ["!=", frappe.session.user],
				},
			)
		else:
			return 0


@frappe.whitelist()
def get_message_readers(message_id: str):
	"""
	Return the channel members who have read `message_id`.

	A member has read the message when their `last_visit` watermark is at or
	after the message's creation. Ordered most recent reader first. Only user
	ids go out: `last_visit` is the member's latest catch-up time, not when
	they read THIS message, so showing it would mislead. The message author is
	excluded (they trivially read their own message). Accepted caveat: in Open
	channels a user who can see the channel but has no Raven Channel Member
	record (never visited) does not appear.
	"""
	message = frappe.db.get_value(
		"Raven Message",
		message_id,
		["channel_id", "creation", "owner", "message_type", "poll_id"],
		as_dict=True,
	)
	if not message:
		frappe.throw(_("Message not found"))

	frappe.has_permission("Raven Channel", doc=message.channel_id, throw=True)

	# An anonymous poll gets no read receipts: the reader list crossed with
	# the vote counts narrows down who voted, defeating the anonymity.
	if message.message_type == "Poll" and message.poll_id:
		if frappe.db.get_value("Raven Poll", message.poll_id, "is_anonymous"):
			frappe.throw(_("Read receipts are not available for anonymous polls."), frappe.PermissionError)

	# Hiding your read receipts is a two-way deal: others can't see yours,
	# and you can't see theirs. (The client hides the action too — this is
	# the backstop.)
	if frappe.db.get_value("Raven User", frappe.session.user, "hide_read_receipts"):
		frappe.throw(
			_("You have hidden your read receipts, so you can't view read receipts either."),
			frappe.PermissionError,
		)

	member = frappe.qb.DocType("Raven Channel Member")
	raven_user = frappe.qb.DocType("Raven User")
	readers = (
		frappe.qb.from_(member)
		# Members who hide their read receipts stay out of everyone's list.
		.join(raven_user)
		.on(raven_user.name == member.user_id)
		.select(member.user_id)
		.where(member.channel_id == message.channel_id)
		.where(member.last_visit >= message.creation)
		.where(member.user_id != message.owner)
		.where(Coalesce(raven_user.hide_read_receipts, 0) == 0)
		.orderby(member.last_visit, order=Order.desc)
		.run(as_dict=True)
	)
	return readers


@frappe.whitelist()
def get_timeline_message_content(doctype: str, docname: str | int):
	"""Raven messages linked to a document, for its Desk form timeline.

	Only for users who can read the document. Each message also needs read
	access to its channel, the same rule search uses. For a thread message,
	the thread's parent channel decides.
	"""
	# Empty, not an error: this runs on every form load.
	if not frappe.has_permission(doctype=doctype, ptype="read", doc=docname):
		return []

	user_id = frappe.session.user
	channel = frappe.qb.DocType("Raven Channel")
	channel_member = frappe.qb.DocType("Raven Channel Member")
	workspace_member = frappe.qb.DocType("Raven Workspace Member")
	message = frappe.qb.DocType("Raven Message")
	user = frappe.qb.DocType("User")
	# A thread channel is named after the message it started from.
	thread_root = frappe.qb.DocType("Raven Message").as_("thread_root")
	perm_channel = frappe.qb.DocType("Raven Channel").as_("perm_channel")
	query = (
		frappe.qb.from_(message)
		.select(
			message.creation,
			message.owner,
			message.name,
			message.text,
			message.file,
			channel.name.as_("channel_id"),
			channel.channel_name,
			channel.type,
			channel.is_direct_message,
			user.full_name,
			channel.is_self_message,
			channel.dm_user_1,
			channel.dm_user_2,
		)
		.join(channel)
		.on(message.channel_id == channel.name)
		.left_join(thread_root)
		.on(thread_root.name == channel.name)
		.left_join(perm_channel)
		.on(
			perm_channel.name
			== Case().when(channel.is_thread == 1, thread_root.channel_id).else_(channel.name)
		)
		.left_join(channel_member)
		.on((channel_member.channel_id == perm_channel.name) & (channel_member.user_id == user_id))
		.left_join(workspace_member)
		.on((workspace_member.workspace == perm_channel.workspace) & (workspace_member.user == user_id))
		.join(user)
		.on(message.owner == user.name)
		.where(channel_access_condition(perm_channel, channel_member, workspace_member, user_id))
		.where(message.link_doctype == doctype)
		.where(message.link_document == str(docname))
	)
	data = query.run(as_dict=True)

	icon = "raven" if desk_has_raven_icon() else "share"
	timeline_contents = []
	for log in data:

		if log.is_direct_message:
			peer_user_id = get_peer_user_id_from_dm_users(log)
			if peer_user_id:
				# Raven User covers bots too. A bot has no User row.
				log["peer_user"] = frappe.get_cached_value("Raven User", peer_user_id, "full_name")
		timeline_contents.append(
			{
				"icon": icon,
				"is_card": True,
				"creation": log.creation,
				"template": "send_message",
				"template_data": log,
			}
		)

	return timeline_contents


file_extensions = {
	"doc": [
		"doc",
		"docx",
		"odt",
		"ott",
		"rtf",
		"txt",
		"dot",
		"dotx",
		"docm",
		"dotm",
		"pages",
	],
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


@frappe.whitelist()
def get_all_files_shared_in_channel(
	channel_id: str,
	file_name: str | None = None,
	file_type: str | None = None,
	start_after: int = 0,
	page_length: int | None = None,
):

	frappe.has_permission("Raven Channel", doc=channel_id, ptype="read", throw=True)

	message = frappe.qb.DocType("Raven Message")
	user = frappe.qb.DocType("Raven User")
	file = frappe.qb.DocType("File")

	query = (
		frappe.qb.from_(message)
		.join(file)
		.on(message.name == file.attached_to_name)
		.join(user)
		.on(message.owner == user.name)
		.select(
			file.name,
			file.file_name,
			file.file_type,
			file.file_size,
			file.file_url,
			message.owner,
			message.creation,
			message.message_type,
			message.thumbnail_width,
			message.thumbnail_height,
			message.file_thumbnail,
			user.full_name,
			user.user_image,
			message.name.as_("message_id"),
		)
		.where(message.channel_id == channel_id)
	)

	# search for file name
	if file_name:
		query = query.where(file.file_name.like("%" + file_name + "%"))

	# search for file type
	if file_type:
		if file_type == "image":
			query = query.where(message.message_type == "Image")
		elif file_type == "file":
			query = query.where(message.message_type == "File")
		elif file_type == "pdf":
			query = query.where(file.file_type == "pdf")
		else:
			# Get the list of extensions for the given file type
			extensions = file_extensions.get(file_type)
			if extensions:
				query = query.where((file.file_type).isin(extensions))
	else:
		query = query.where(message.message_type.isin(["Image", "File"]))

	files = (
		query.orderby(message.creation, order=Order["desc"])
		.limit(page_length)
		.offset(start_after)
		.run(as_dict=True)
	)

	return files


# The Raven Message fields that survive a forward. Everything else (batch id,
# poll, reactions, reply link, bot fields) belongs to the source conversation or is
# overridden at insert time by add_forwarded_message_to_channel.
FORWARDABLE_FIELDS = [
	"text",
	"json",
	"file",
	"file_thumbnail",
	"file_size",
	"message_type",
	"content",
	"link_doctype",
	"link_document",
	"thumbnail_width",
	"thumbnail_height",
	"blurhash",
	"links",
	"hide_link_preview",
	"is_reply",
	"replied_message_details",
]


def _forward_payloads(message_id: str) -> list[dict]:
	"""
	Forward payloads for a message, built from the database. A message that is
	part of a batch (several files plus a caption sent at once) expands to every
	member of the batch, oldest first; any other message comes back as a list of
	one — so the caller doesn't need a separate path.

	The rows come from the database, not from the client, so the caller's access
	to the source channel is checked here. One channel check covers all members:
	a batch always lives in one channel.
	"""
	anchor = frappe.db.get_value(
		"Raven Message", message_id, ["channel_id", "message_batch_id"], as_dict=True
	)
	if not anchor:
		frappe.throw(_("Message not found"), frappe.DoesNotExistError)

	if not frappe.has_permission(doctype="Raven Channel", doc=anchor.channel_id, ptype="read"):
		frappe.throw(_("You don't have permission to view this message"), frappe.PermissionError)

	if anchor.message_batch_id:
		filters = {"channel_id": anchor.channel_id, "message_batch_id": anchor.message_batch_id}
	else:
		filters = {"name": message_id}
	# linked_message is fetched but NOT forwarded — it points at a message in the source
	# channel, so the copy can't keep the link. It's only used to read the quoted body.
	members = frappe.get_all(
		"Raven Message",
		filters=filters,
		fields=[*FORWARDABLE_FIELDS, "linked_message"],
		order_by="creation asc",
	)

	payloads = []
	for member in members:
		payload = {
			field: member.get(field) for field in FORWARDABLE_FIELDS if member.get(field) is not None
		}
		# Forwarding drops the reply link, so inline the quoted message into `text` up
		# front. `json` goes with it: it still holds the unquoted body, and the copy
		# should have one body that carries the quote.
		if payload.get("is_reply"):
			# Voice, Location and Contact keep their own body: prepending the quote to a link
			# would mangle it, and `json` is the content.
			if payload.get("message_type") not in _JSON_PAYLOAD_TYPES:
				quote = build_reply_blockquote(
					payload.get("replied_message_details"), linked_message=member.get("linked_message")
				)
				if quote:
					payload["text"] = quote + (payload.get("text") or "")
				payload.pop("json", None)
			# The copy carries the quote in its body, so it is not a reply: leaving the
			# snapshot on it would be dead data describing another channel's message.
			payload.pop("is_reply", None)
			payload.pop("replied_message_details", None)
		payloads.append(payload)
	return payloads


@frappe.whitelist(methods=["POST"])
def forward_message(
	message_receivers: list[dict],
	forwarded_message: dict | None = None,
	message_id: str | None = None,
):
	"""
	Forward a message to multiple users/ or in multiple channels
	"""
	# The copy is always built from the database, including every member when
	# the message is part of a batch. The v3 client sends just the message id.
	# Older clients (the old mobile app) send the whole message: only its name
	# is used, so they can't forward content or files that aren't theirs to read.
	if not message_id and forwarded_message:
		message_id = forwarded_message.get("name")
	if not message_id:
		frappe.throw(_("Nothing to forward"))

	payloads = _forward_payloads(message_id)
	for receiver in message_receivers:
		if receiver["type"] == "User":
			channel_id = create_direct_message_channel(receiver["name"])
		else:
			channel_id = receiver["name"]
		# A fresh batch id per destination, so a batch's copies group into one
		# album there without fusing with any other batch.
		new_batch_id = frappe.generate_hash(length=12) if len(payloads) > 1 else None
		for payload in payloads:
			if new_batch_id:
				payload = {**payload, "message_batch_id": new_batch_id}
			add_forwarded_message_to_channel(channel_id, payload)
	return "messages forwarded"


def add_forwarded_message_to_channel(channel_id: str, forwarded_message: dict):
	"""
	Forward a message to a channel - copy over the message,
	change the owner to the current user and timestamp to now,
	mark it as forwarded
	"""
	# If the forwarded message has a file, we need to remove the "fid" from the URL - this is done so that the new user can access the file
	if forwarded_message.get("file"):
		forwarded_message["file"] = forwarded_message["file"].split("?")[0]
	doc = frappe.get_doc(
		{
			"doctype": "Raven Message",
			**forwarded_message,
			"channel_id": channel_id,
			"name": None,
			"owner": frappe.session.user,
			"creation": frappe.utils.now_datetime(),
			"modified": frappe.utils.now_datetime(),
			"is_continuation": 0,
			"is_edited": 0,
			"is_reply": 0,
			"is_forwarded": 1,
			"is_thread": 0,
			"replied_message_details": None,
			"message_reactions": None,
			"linked_message": None,
		}
	)
	doc.insert()
	return "message forwarded"


def get_quoted_author_name(details) -> str:
	"""The name to show for a quoted message. A bot message is shown under the bot, not its owner."""
	bot = details.get("is_bot_message") and details.get("bot")
	if bot:
		return frappe.get_cached_value("Raven User", bot, "full_name") or bot

	owner = details.get("owner")
	return (owner and frappe.get_cached_value("User", owner, "full_name")) or owner or ""


def build_reply_blockquote(replied_message_details=None, linked_message: str | None = None) -> str:
	"""
	Build a Tiptap-compatible blockquote (HTML) from the message a reply points at,
	used when forwarding a reply so the quote is inlined into the forwarded body.

	`linked_message` is the preferred source — the quoted message is read LIVE, so the
	quote keeps its rich body (mentions, formatting, links) and reflects any later edit.
	No extra permission check is needed: the caller has already been checked for read
	access to the source channel, and a reply's linked message is always in that same
	channel (RavenMessage.validate_linked_message).

	`replied_message_details` is the fallback, for older clients that post their own
	forward payload. Those snapshots only carry HTML if they predate the change that
	stopped storing it (see RavenMessage.before_insert), so newer ones quote as plain
	text.
	"""
	details = None

	if linked_message:
		details = frappe.db.get_value(
			"Raven Message",
			linked_message,
			["text", "content", "message_type", "owner", "is_bot_message", "bot"],
			as_dict=True,
		)

	if not details:
		details = replied_message_details
		if isinstance(details, str):
			details = frappe.parse_json(details)

	if not details:
		return ""

	author = get_quoted_author_name(details)

	# Text replies keep their rich HTML body; for any other type (Image, File, Poll, ...)
	# `content` holds the derived teaser (e.g. the file/image name).
	if details.get("message_type") == "Text" and details.get("text"):
		body = details["text"]
	else:
		body = f"<p>{frappe.utils.escape_html(details.get('content') or '')}</p>"

	return (
		f"<blockquote><p><strong>{frappe.utils.escape_html(author)}</strong></p>{body}</blockquote>"
	)


@frappe.whitelist(methods=["POST"])
def attach_file_to_document(message_ids: list[str], doctype: str, docname: str | int):
	"""
	Attach files shared on Raven to another document — one File row per message, e.g. for
	a multi-file batch the user ticks in bulk (messages sharing a message_batch_id).

	A Raven Message stores only the file URL, so each File doc has to be found via the
	message it is attached to. Doing that lookup here rather than on the client means a
	missing File row or a failed permission check surfaces as a real error instead of a
	silent no-op — for every message in the list, not just the first, and the whole call
	is all-or-nothing: nothing is attached until every message in the list has been found
	to have a file.
	"""
	from frappe.handler import check_write_permission

	for message_id in message_ids:
		if not frappe.has_permission(doctype="Raven Message", doc=message_id, ptype="read"):
			frappe.throw(_("You don't have permission to access this message"), frappe.PermissionError)

	# Permission on the TARGET doc — same check frappe.handler.upload_file runs. Checked once:
	# it's the same target document for every file in the list.
	check_write_permission(doctype, docname)

	# Resolve every source file before inserting anything, so a message with no File row
	# throws before any File row is created — no partial attachment left behind.
	files = []
	for message_id in message_ids:
		file = frappe.db.get_value(
			"File",
			{
				"attached_to_doctype": "Raven Message",
				"attached_to_name": message_id,
				"attached_to_field": "file",
			},
			["name", "file_url", "file_name", "is_private"],
			as_dict=True,
		)

		if not file:
			frappe.throw(_("No file found on this message"), frappe.DoesNotExistError)

		files.append(file)

	attached_file_names = []
	for file in files:
		source = frappe.get_doc("File", file.name)
		# create_attachment_copy reuses the existing blob (flags.copy_from_existing_file
		# short-circuits before_insert), so the file is read once instead of twice and a
		# lowered max-file-size limit can't throw on a file already on the server. Not
		# available on Frappe v15 (landed 2026-04-11), which pyproject.toml still supports
		# — fall back to the old insert path there.
		if hasattr(source, "create_attachment_copy"):
			attached_file = source.create_attachment_copy(doctype, docname)
		else:
			attached_file = frappe.get_doc(
				{
					"doctype": "File",
					"attached_to_doctype": doctype,
					"attached_to_name": docname,
					"file_name": file.file_name,
					"file_url": file.file_url,
					"is_private": file.is_private,
				}
			).insert()
		attached_file_names.append(attached_file.name)

	return attached_file_names


@frappe.whitelist()
def download_batch_files(message_ids: list[str] | str):
	"""
	Zip every file in a multi-file message into one download.

	Firing N browser downloads instead is unreliable where it matters: Chrome interrupts
	with a "Download multiple files?" prompt, Safari commonly honours only the first, and
	on iOS nothing lands at all — the single-file path works there only because it routes
	through the Web Share sheet, which cannot take N files. One zip is an ordinary
	download on every platform.

	Deliberately NOT all-or-nothing, unlike attach_file_to_document: a message with no
	File row is skipped rather than fatal, because a batch's caption is a plain Text
	message and zipping the files that do exist is the useful outcome. It throws only when
	nothing at all resolves.
	"""
	import re

	from frappe.core.doctype.file.file import File
	from frappe.utils import today

	# A GET query carries the list as JSON text.
	if isinstance(message_ids, str):
		message_ids = frappe.parse_json(message_ids)

	for message_id in message_ids:
		if not frappe.has_permission(doctype="Raven Message", doc=message_id, ptype="read"):
			frappe.throw(_("You don't have permission to access this message"), frappe.PermissionError)

	file_names = []
	channel_id = None
	for message_id in message_ids:
		if channel_id is None:
			channel_id = frappe.db.get_value("Raven Message", message_id, "channel_id")

		file_name = frappe.db.get_value(
			"File",
			{
				"attached_to_doctype": "Raven Message",
				"attached_to_name": message_id,
				"attached_to_field": "file",
			},
			"name",
		)
		if file_name:
			file_names.append(file_name)

	if not file_names:
		frappe.throw(_("No files found on these messages"), frappe.DoesNotExistError)

	# Name the zip after the channel rather than Frappe's generic files.zip, so a Downloads
	# folder full of them stays readable.
	channel_name = (
		frappe.db.get_value("Raven Channel", channel_id, "channel_name") if channel_id else None
	)
	slug = re.sub(r"[^a-z0-9]+", "-", (channel_name or "").lower()).strip("-")

	frappe.response["filename"] = f"{slug or 'raven-files'}-{today()}.zip"
	# zip_files re-checks read permission on every File it packs, so this stays safe even
	# if the permission loop above is ever loosened.
	frappe.response["filecontent"] = File.zip_files(file_names)
	frappe.response["type"] = "download"

import json

import frappe
from frappe.utils import sbool

from raven.links import is_preview_blocked, normalize_url


@frappe.whitelist(methods=["GET"])
def get_preview_link(urls: list[str] | str):
	"""
	Old endpoint, kept only because the v2 frontend still calls it.
	It is now a read-only lookup of previews the server already stored
	(see raven/links.py). It never fetches. v3 gets its own get_previews
	endpoint in Layer 3 of the plan.
	"""
	empty_data = {
		"title": "",
		"description": "",
		"image": "",
		"force_title": "",
		"absolute_image": "",
		"site_name": "",
	}

	if not urls or urls == "[]":
		return []

	frappe.only_for("Raven User")

	if isinstance(urls, str):
		urls = json.loads(urls)

	# Previews are stored under the normalized spelling. Normalize each raw
	# URL the same way, then look them all up in one query.
	normalized_by_raw = {url: normalize_url(url) for url in urls}
	# The blocklist beats stored data — a doc may predate the block.
	lookup = [
		normalized
		for normalized in normalized_by_raw.values()
		if normalized and not is_preview_blocked(normalized)
	]

	stored = {}
	if lookup:
		for row in frappe.get_all(
			"Raven Link Preview",
			filters={"url": ("in", lookup)},
			fields=["url", "title", "description", "image", "site_name"],
		):
			stored[row.url] = row

	results = []
	for url in urls:
		row = stored.get(normalized_by_raw.get(url))
		# A shell doc with no fetched content yet is the same as no preview.
		if row and row.title:
			results.append(
				{
					"title": row.title or "",
					"description": row.description or "",
					"image": row.image or "",
					"force_title": row.title or "",
					"absolute_image": row.image or "",
					"site_name": row.site_name or "",
				}
			)
		else:
			results.append(empty_data)

	return results


# One screen of messages at most. A bigger batch means something is
# calling this wrong.
MAX_PREVIEW_BATCH = 50


def previews_for_urls(urls: list[str]) -> dict:
	"""
	Look up stored previews for a list of RAW urls, exactly as they appear
	in messages. Returns a dict keyed by those same raw urls. A url with no
	stored preview maps to None.

	Steps: normalize each url, drop blocked ones, load all matching
	previews in one query. This never fetches from the internet — that is
	the background job's work (raven/links.py).

	Shared by the get_previews endpoint and the chat stream's side-car
	(Phase 5 in docs/link-previews-plan.md), so the two can't drift apart.
	"""
	normalized_by_raw = {url: normalize_url(url) for url in urls}
	# The blocklist beats stored data — a doc may predate the block.
	lookup = {
		normalized
		for normalized in normalized_by_raw.values()
		if normalized and not is_preview_blocked(normalized)
	}

	stored = {}
	if lookup:
		for row in frappe.get_all(
			"Raven Link Preview",
			filters={"url": ("in", list(lookup))},
			fields=[
				"url",
				"provider",
				"status",
				"title",
				"description",
				"image",
				"image_width",
				"image_height",
				"site_name",
				"metadata",
			],
		):
			# The JSON column comes back as a string. The client wants a dict.
			row.metadata = json.loads(row.metadata) if row.metadata else None
			stored[row.url] = row

	return {url: stored.get(normalized_by_raw.get(url)) for url in urls}


@frappe.whitelist(methods=["POST"])
def get_previews(urls: list[str] | str):
	"""
	The v3 read endpoint. Takes RAW urls exactly as they appear in
	messages and returns stored previews keyed by them — see
	previews_for_urls for the semantics.

	POST although it only reads: a window's batch of urls (up to 50 x 500
	chars) does not fit safely in a query string.
	"""
	if not urls or urls == "[]":
		return {}

	frappe.only_for("Raven User")

	if isinstance(urls, str):
		urls = json.loads(urls)

	return previews_for_urls(urls[:MAX_PREVIEW_BATCH])


@frappe.whitelist(methods=["POST"])
def hide_link_preview(message_id: str, hide: bool = True):
	"""Remove a message's link preview for everyone, or bring it back with hide=False.

	It changes what every reader sees, so only its sender may.
	"""
	message = frappe.get_doc("Raven Message", message_id)
	# Same rule as editing the message: its sender, while still a channel member.
	message.check_permission("write")

	message.hide_link_preview = 1 if sbool(hide) else 0
	message.flags.editing_metadata = True
	message.save()

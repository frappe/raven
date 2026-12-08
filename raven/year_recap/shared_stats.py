import re
from collections import Counter

import frappe
from frappe.query_builder import DocType
from frappe.query_builder.functions import Count, IfNull

from raven.links import detect_provider, normalize_url
from raven.year_recap.window import human_messages

IMAGE_LIMIT = 5
SITE_LIMIT = 4
OTHER_PROVIDER = "Other"
RAVEN_PROVIDER = "Raven Link"
LEGACY_LINK_SEPARATOR = re.compile(r"[|\n]")


def shared_images(user: str, window) -> dict | None:
	"""Images the user sent in the window, with the newest ones still reachable."""
	message = DocType("Raven Message")
	count_query = (
		frappe.qb.from_(message)
		.select(Count(message.name))
		.where((message.owner == user) & (message.message_type == "Image"))
	)
	count = human_messages(count_query, message, window).run()[0][0]
	if not count:
		return None
	return {"count": count, "recent": _recent_images(user, window)}


def _recent_images(user: str, window) -> list[dict]:
	message = DocType("Raven Message")
	member = DocType("Raven Channel Member")
	query = (
		frappe.qb.from_(message)
		.join(member)
		.on((member.channel_id == message.channel_id) & (member.user_id == user))
		.select(
			message.name,
			message.file,
			message.blurhash,
		)
		.where((message.owner == user) & (message.message_type == "Image"))
		.orderby(message.creation, order=frappe.qb.desc)
		.orderby(message.name)
		.limit(IMAGE_LIMIT)
	)
	return [
		{"message": name, "file": file, "blurhash": blurhash}
		for name, file, blurhash in human_messages(query, message, window).run()
	]


def shared_links(user: str, window) -> dict | None:
	"""Links the user shared in the window, grouped by site."""
	counts = _stored_link_counts(user, window) + _legacy_link_counts(user, window)
	total = sum(counts.values())
	if not total:
		return None
	sites = _top_sites(counts)
	return {"count": total, "sites": sites, "others": total - sum(site["count"] for site in sites)}


def _top_sites(counts: Counter) -> list[dict]:
	named = [(provider, count) for provider, count in counts.items() if provider != OTHER_PROVIDER]
	named.sort(key=lambda site: (-site[1], site[0]))
	return [{"provider": provider, "count": count} for provider, count in named[:SITE_LIMIT]]


def _stored_link_counts(user: str, window) -> Counter:
	message = DocType("Raven Message")
	link = DocType("Raven Message Links")
	provider = IfNull(link.provider, "")
	query = (
		frappe.qb.from_(message)
		.join(link)
		.on(link.parent == message.name)
		.select(provider, Count(link.name))
		.where((message.owner == user) & (provider != RAVEN_PROVIDER))
		.groupby(provider)
	)
	counts = Counter()
	for name, count in human_messages(query, message, window).run():
		counts[name or OTHER_PROVIDER] += count
	return counts


def _legacy_link_counts(user: str, window) -> Counter:
	"""Providers of links in the old text column, for messages without link rows."""
	message = DocType("Raven Message")
	link = DocType("Raven Message Links")
	query = (
		frappe.qb.from_(message)
		.left_join(link)
		.on(link.parent == message.name)
		.select(message.links)
		.where((message.owner == user) & link.name.isnull() & (message.links != ""))
	)
	urls = (
		url.strip()
		for (text,) in human_messages(query, message, window).run()
		for url in LEGACY_LINK_SEPARATOR.split(text)
		if url.strip()
	)
	providers = (detect_provider(normalize_url(url)) or OTHER_PROVIDER for url in urls)
	return Counter(provider for provider in providers if provider != RAVEN_PROVIDER)

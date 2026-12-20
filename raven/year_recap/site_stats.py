import frappe
from frappe.query_builder import DocType, Order
from frappe.query_builder.functions import Count

from raven.year_recap.window import human_messages, year_bounds

QUALIFY_THRESHOLD = 1000
CACHE_SECONDS = 86400
# Site stats outlive a day, so last night's are still there while tonight's are built.
SITE_CACHE_SECONDS = 2 * CACHE_SECONDS
SHOWN_SENDERS = 5


def cache_key(year: int) -> str:
	return f"raven:year_recap:site:{year}"


def build_site_stats(year: int) -> dict:
	"""The year's message count, whether it is enough for a recap, and then the top senders."""
	window = year_bounds(year)
	total = count_messages(window)
	qualifies = total >= QUALIFY_THRESHOLD
	senders = top_senders(window) if qualifies else []
	return {"total_messages": total, "qualifies": qualifies, "top_senders": senders}


def count_cache_key(year: int) -> str:
	return f"raven:year_recap:count:{year}"


def has_enough_messages(year: int) -> bool:
	"""Whether the year has QUALIFY_THRESHOLD human messages, cached for a day."""
	cached = frappe.cache.get_value(count_cache_key(year))
	if cached is not None:
		return bool(cached)
	enough = _threshold_row_exists(year_bounds(year))
	frappe.cache.set_value(count_cache_key(year), int(enough), expires_in_sec=CACHE_SECONDS)
	return enough


def _threshold_row_exists(window) -> bool:
	message = DocType("Raven Message")
	query = (
		frappe.qb.from_(message)
		.select(message.name)
		.orderby(message.creation)
		.limit(1)
		.offset(QUALIFY_THRESHOLD - 1)
	)
	return bool(human_messages(query, message, window).run())


def get_site_stats(year: int) -> dict | None:
	"""The site stats the nightly build cached, or None before its first run."""
	return frappe.cache.get_value(cache_key(year))


def refresh_site_stats(year: int) -> dict:
	"""Build the year's site stats, cache them and return them."""
	stats = build_site_stats(year)
	frappe.cache.set_value(cache_key(year), stats, expires_in_sec=SITE_CACHE_SECONDS)
	return stats


def count_messages(window) -> int:
	"""Human messages in the window across every channel."""
	message = DocType("Raven Message")
	query = frappe.qb.from_(message).select(Count(message.name))
	return human_messages(query, message, window).run()[0][0]


def top_senders(window) -> list[dict]:
	"""The people who sent the most messages in the window. Bots and disabled users are left out."""
	message = DocType("Raven Message")
	person = DocType("Raven User")
	sent = Count(message.name)
	query = (
		frappe.qb.from_(message)
		.join(person)
		.on(person.name == message.owner)
		.select(person.name.as_("user"), person.full_name, person.user_image.as_("image"))
		.select(sent.as_("count"))
		.where((person.enabled == 1) & ((person.type != "Bot") | person.type.isnull()))
		.groupby(person.name, person.full_name, person.user_image)
	)
	ranked = query.orderby(sent, order=Order.desc).orderby(person.name).limit(SHOWN_SENDERS)
	return human_messages(ranked, message, window).run(as_dict=True)

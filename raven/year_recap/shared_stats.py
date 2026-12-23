import re
from collections import Counter

import frappe
from frappe.query_builder import DocType
from frappe.query_builder.functions import Count, IfNull
from frappe.utils import cint

from raven.links import detect_provider, normalize_url
from raven.year_recap.window import human_messages

IMAGE_LIMIT = 5
SAME_DAY_LIMIT = 2
SMALLEST_SIDE = 150
LONGEST_RATIO = 2.5
LEAD_SIDE = 400
PHOTO_EXTENSIONS = {"jpg", "jpeg", "webp"}
PHOTO_SCORE = 5
REACTOR_CAP = 5
SITE_LIMIT = 4
OTHER_PROVIDER = "Other"
RAVEN_PROVIDER = "Raven Link"
LEGACY_LINK_SEPARATOR = re.compile(r"[|\n]")


def shared_images(user: str, shared) -> dict | None:
	"""Images the user sent in the year, with the best-looking ones in channels they can still read."""
	images = _image_rows(user, shared.window)
	if not images:
		return None
	return {"count": len(images), "picks": _picked_images(user, shared, images)}


def _picked_images(user: str, shared, images: list[dict]) -> list[dict]:
	"""Readable images that fit a tile, best first, at most two a day, the first big one leading."""
	candidates = [image for image in images if _fits_a_tile(image)]
	shared.channels.load({image["channel"] for image in candidates})
	reactors = _reactor_counts(user, shared.window)
	ranked = sorted(
		(image for image in candidates if shared.can_read(user, image["channel"])),
		key=lambda image: _rank(image, reactors.get(image["name"], 0)),
	)
	return [_pick(user, image) for image in _lead_with_big(_spread(ranked))]


def _pick(user: str, image: dict) -> dict:
	"""What the slide draws, and what the media viewer needs to open it."""
	return {
		"message": image["name"],
		"file": image["file"],
		"width": cint(image["image_width"]),
		"height": cint(image["image_height"]),
		"owner": user,
		"creation": image["creation"],
	}


def _image_rows(user: str, window) -> list[dict]:
	message = DocType("Raven Message")
	query = (
		frappe.qb.from_(message)
		.select(
			message.name,
			message.file,
			message.creation,
			message.image_width,
			message.image_height,
			message.channel_id.as_("channel"),
		)
		.where(_own_images(message, user))
	)
	return human_messages(query, message, window).run(as_dict=True)


def _side_lengths(image: dict) -> tuple[float, float] | None:
	"""Short and long side, or None when a dimension is missing or not a number."""
	try:
		sides = sorted((float(image["image_width"]), float(image["image_height"])))
	except (TypeError, ValueError):
		return None
	return sides[0], sides[1]


def _fits_a_tile(image: dict) -> bool:
	sides = _side_lengths(image)
	return bool(sides) and sides[0] >= SMALLEST_SIDE and sides[1] <= LONGEST_RATIO * sides[0]


def _reactor_counts(user: str, window) -> dict[str, int]:
	"""Message name to the number of other people who reacted to it."""
	message = DocType("Raven Message")
	reaction = DocType("Raven Message Reaction")
	query = (
		frappe.qb.from_(reaction)
		.join(message)
		.on(reaction.message == message.name)
		.select(message.name, Count(reaction.owner).distinct())
		.where(_own_images(message, user) & (reaction.owner != user))
		.groupby(message.name)
	)
	return dict(human_messages(query, message, window).run())


def _rank(image: dict, reactors: int) -> tuple:
	"""Sort key: score descending, newest, then name."""
	extension = (image["file"] or "").rsplit(".", 1)[-1].lower()
	score = (PHOTO_SCORE if extension in PHOTO_EXTENSIONS else 0) + min(reactors, REACTOR_CAP)
	return -score, -image["creation"].timestamp(), image["name"]


def _spread(ranked: list[dict]) -> list[dict]:
	"""The first IMAGE_LIMIT images, skipping one when its day already has SAME_DAY_LIMIT."""
	days: Counter = Counter()
	taken = []
	for image in ranked:
		day = image["creation"].date()
		if days[day] >= SAME_DAY_LIMIT:
			continue
		days[day] += 1
		taken.append(image)
		if len(taken) == IMAGE_LIMIT:
			break
	return taken


def _lead_with_big(images: list[dict]) -> list[dict]:
	"""Move the first image with a short side of LEAD_SIDE or more to the front."""
	for position, image in enumerate(images):
		if _side_lengths(image)[0] >= LEAD_SIDE:
			return [image, *images[:position], *images[position + 1 :]]
	return images


def _own_images(message, user: str):
	return (message.owner == user) & (message.message_type == "Image")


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

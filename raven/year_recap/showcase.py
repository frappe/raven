import frappe
from frappe.query_builder import DocType
from frappe.query_builder.functions import Count, Lower, Max

from raven.links import fetch_missing_preview, youtube_video_id
from raven.year_recap.window import human_messages

SHOWN_PICKS = 5
MEMES_CHANNEL = "memes"
MUSIC_CHANNEL = "music"
MUSIC_PROVIDERS = ("Spotify", "YouTube Music", "Apple Music", "SoundCloud", "YouTube")
# A post on X in the memes channel counts as a meme.
POST_PROVIDER = "X"
PREVIEW_FIELDS = ("title", "description", "image")
NO_PREVIEW = dict.fromkeys(PREVIEW_FIELDS)


class Showcase:
	"""The year's top memes and music, from the channels with those names. Built once for the whole batch."""

	def __init__(self, shared):
		self.shared = shared
		self.memes = _section(MEMES_CHANNEL, "picks", _top_memes, shared.window)
		self.music = _section(MUSIC_CHANNEL, "links", _top_music, shared.window)

	def for_user(self, user: str) -> dict:
		"""Each section the user can read. Being a member of the channel is not needed."""
		return {"memes": self._readable(user, self.memes), "music": self._readable(user, self.music)}

	def _readable(self, user: str, section: dict | None) -> dict | None:
		if not section or not self.shared.can_read(user, section["channel"]):
			return None
		return section


def _section(channel_name: str, key: str, top, window) -> dict | None:
	"""A channel's top items, or None when there is no such channel or nothing to show."""
	channel = _named_channel(channel_name)
	items = channel and top(channel.name, window)
	if not items:
		return None
	return {"channel": channel.name, "channel_name": channel.channel_name, key: items}


def _named_channel(channel_name: str) -> dict | None:
	"""The channel with this name, in any case, that is not archived. The latest active one wins."""
	channel = DocType("Raven Channel")
	rows = (
		frappe.qb.from_(channel)
		.select(channel.name, channel.channel_name)
		.where(
			(Lower(channel.channel_name) == channel_name)
			& (channel.is_archived == 0)
			& (channel.is_thread == 0)
			& (channel.is_direct_message == 0)
		)
		.orderby(channel.last_message_timestamp, order=frappe.qb.desc)
		.limit(1)
		.run(as_dict=True)
	)
	return rows[0] if rows else None


def _top_memes(channel: str, window) -> list[dict]:
	"""The channel's images and posts on X with the most reactions. One without a reaction is not listed."""
	rows = _meme_rows(channel, window)
	previews = _fetched_previews([(row.link, POST_PROVIDER) for row in rows if row.link])
	memes = [_meme(row, previews) for row in rows]
	return [meme for meme in memes if meme][:SHOWN_PICKS]


def _meme_rows(channel: str, window) -> list[dict]:
	"""Images and messages with a link to X, most reactions first. More than are shown, as a post can drop out."""
	message = DocType("Raven Message")
	reaction = DocType("Raven Message Reaction")
	link = DocType("Raven Message Links")
	count = Count(reaction.name).distinct()
	query = (
		frappe.qb.from_(message)
		.join(reaction)
		.on(reaction.message == message.name)
		.left_join(link)
		.on((link.parent == message.name) & (link.provider == POST_PROVIDER))
		.select(message.name.as_("message"), message.file, message.owner, message.creation)
		.select(message.message_type, Max(link.normalized_url).as_("link"), count.as_("reactions"))
		.where(message.channel_id == channel)
		.where((message.message_type == "Image") | link.name.isnotnull())
		.groupby(message.name, message.file, message.owner, message.creation, message.message_type)
		.orderby(count, order=frappe.qb.desc)
		.orderby(message.creation, order=frappe.qb.desc)
		.limit(SHOWN_PICKS * 2)
	)
	return human_messages(query, message, window).run(as_dict=True)


def _meme(row: dict, previews: dict[str, dict]) -> dict | None:
	"""An image as it is. A post is shown from its preview, and is left out when it has none."""
	meme = {key: row[key] for key in ("message", "owner", "creation", "reactions")}
	if row.message_type == "Image":
		return {**meme, "file": row.file, "post": None}
	preview = previews.get(row.link)
	if not preview or not preview["description"]:
		return None
	post = {"url": row.link, "author": preview["title"], "text": preview["description"]}
	return {**meme, "file": None, "post": {**post, "image": preview["image"]}}


def _top_music(channel: str, window) -> list[dict]:
	"""The channel's music links: most reactions first, then most often shared."""
	links = _music_links(channel, window)
	previews = _fetched_previews([(link.url, link.provider) for link in links])
	return [_song(link, previews.get(link.url, NO_PREVIEW)) for link in links]


def _song(link: dict, preview: dict) -> dict:
	"""The link with its title and cover. A YouTube link without a stored cover uses the video's thumbnail."""
	video = youtube_video_id(link.url)
	thumbnail = f"https://i.ytimg.com/vi/{video}/hqdefault.jpg" if video else None
	return {**link, "title": preview["title"], "image": preview["image"] or thumbnail}


def _music_links(channel: str, window) -> list[dict]:
	message = DocType("Raven Message")
	link = DocType("Raven Message Links")
	reaction = DocType("Raven Message Reaction")
	reactions = Count(reaction.name).distinct()
	shares = Count(message.name).distinct()
	query = (
		frappe.qb.from_(link)
		.join(message)
		.on(message.name == link.parent)
		.left_join(reaction)
		.on(reaction.message == message.name)
		.select(link.normalized_url.as_("url"), Max(link.provider).as_("provider"))
		.select(reactions.as_("reactions"), shares.as_("shares"))
		.where((message.channel_id == channel) & link.provider.isin(MUSIC_PROVIDERS))
		.where(link.normalized_url != "")
		.groupby(link.normalized_url)
		.orderby(reactions, order=frappe.qb.desc)
		.orderby(shares, order=frappe.qb.desc)
		.orderby(Max(message.creation), order=frappe.qb.desc)
		.limit(SHOWN_PICKS)
	)
	return human_messages(query, message, window).run(as_dict=True)


def _fetched_previews(links: list[tuple[str, str]]) -> dict[str, dict]:
	"""
	Link address to what its preview holds. `links` are (address, provider) pairs.
	A link shared before previews existed gets its preview fetched here first.
	A link whose preview cannot be fetched is left out.
	"""
	if not links:
		return {}
	for url, provider in links:
		fetch_missing_preview(url, provider)
	filters = {"url": ("in", [url for url, _ in links]), "status": "Fetched"}
	rows = frappe.get_all("Raven Link Preview", filters, ["url", *PREVIEW_FIELDS])
	return {row.url: {field: row[field] or None for field in PREVIEW_FIELDS} for row in rows}

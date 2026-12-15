from datetime import date
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, now_datetime

from raven.year_recap import site_stats
from raven.year_recap.site_stats import (
	build_site_stats,
	get_site_stats,
	has_enough_messages,
	warm_site_stats,
)
from raven.year_recap.user_stats import _display_channel, build_user_stats

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]

ME = "test@example.com"
PERSON_A = "test1@example.com"
PERSON_B = "test2@example.com"
BOT = "test3@example.com"
# A year no other test writes to, so leftover site data cannot leak into counts.
YEAR = 2031


class TestUserStats(IntegrationTestCase):
	def setUp(self):
		# Inserting messages would write them into the site's search index; a rollback can't undo that.
		self.no_indexing = patch("frappe.search.sqlite_search.update_doc_index")
		self.no_indexing.start()
		for user in (ME, PERSON_A, PERSON_B, BOT):
			frappe.get_doc("User", user).add_roles("Raven User")
		frappe.set_user("Administrator")
		self.workspace = frappe.get_doc(
			{
				"doctype": "Raven Workspace",
				"workspace_name": "Recap Workspace",
				"type": "Public",
			}
		).insert()
		self.channel = self._channel("recap-main")
		frappe.clear_cache()

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		self.no_indexing.stop()
		frappe.clear_cache()

	def _channel(self, name, **fields):
		doc = {
			"doctype": "Raven Channel",
			"channel_name": name,
			"type": "Public",
			"workspace": self.workspace.name,
		}
		return frappe.get_doc({**doc, **fields}).insert().name

	def _dm(self, first, second, **fields):
		doc = {
			"doctype": "Raven Channel",
			"channel_name": f"{first} _ {second}",
			"is_direct_message": 1,
		}
		return frappe.get_doc({**doc, **fields}).insert().name

	def _message(self, channel, owner=ME, creation="2031-03-01 10:00:00", text="hello", **fields):
		name = (
			frappe.get_doc(
				{
					"doctype": "Raven Message",
					"channel_id": channel,
					"message_type": "Text",
					"text": text,
				}
			)
			.insert()
			.name
		)
		values = {"creation": creation, "owner": owner, **fields}
		frappe.db.set_value("Raven Message", name, values, update_modified=False)
		return name

	def _react(
		self,
		message,
		reaction="👍",
		owner=ME,
		is_custom=0,
		creation="2031-03-02 10:00:00",
		escaped=None,
	):
		channel = frappe.db.get_value("Raven Message", message, "channel_id")
		name = (
			frappe.get_doc(
				{
					"doctype": "Raven Message Reaction",
					"message": message,
					"channel_id": channel,
					"reaction": reaction,
					"is_custom": is_custom,
					"reaction_escaped": escaped or reaction.encode("unicode-escape").decode().replace("\\u", ""),
				}
			)
			.insert()
			.name
		)
		frappe.db.set_value(
			"Raven Message Reaction",
			name,
			{"owner": owner, "creation": creation},
			update_modified=False,
		)

	def test_counts_exclude_bots_and_system(self):
		for _ in range(3):
			self._message(self.channel)
		self._message(self.channel, is_bot_message=1)
		self._message(self.channel, message_type="System")
		self.assertEqual(build_user_stats(ME, YEAR)["your_messages"], 3)

	def test_last_second_of_year_counts(self):
		self._message(self.channel, creation="2031-12-31 23:59:59")
		self._message(self.channel, creation="2032-01-01 00:00:00")
		self.assertEqual(build_user_stats(ME, YEAR)["your_messages"], 1)

	def test_people_both_directions_and_order(self):
		dm_b = self._dm(ME, PERSON_B)
		dm_a = self._dm(ME, PERSON_A)
		for owner in (PERSON_A, PERSON_A, PERSON_A, ME, ME):
			self._message(dm_a, owner=owner)
		for owner in (ME, PERSON_B):
			self._message(dm_b, owner=owner)
		self._message(self._dm(ME, ME, is_self_message=1))
		self._message(self._dm(ME, BOT), owner=BOT)
		frappe.db.set_value("Raven User", BOT, "type", "Bot")
		stats = build_user_stats(ME, YEAR)
		self.assertEqual([person["user"] for person in stats["people"]], [PERSON_A, PERSON_B])
		self.assertEqual([person["count"] for person in stats["people"]], [5, 2])
		self.assertEqual(stats["channels"], [])

	def test_people_tie_goes_to_most_recent_activity(self):
		dm_a = self._dm(ME, PERSON_A)
		dm_b = self._dm(ME, PERSON_B)
		for dm in (dm_a, dm_b):
			self._message(dm)
		frappe.db.set_value("Raven Channel", dm_a, "last_message_timestamp", "2031-01-01 10:00:00")
		frappe.db.set_value("Raven Channel", dm_b, "last_message_timestamp", "2031-06-01 10:00:00")
		people = build_user_stats(ME, YEAR)["people"]
		self.assertEqual([person["user"] for person in people], [PERSON_B, PERSON_A])

	def test_most_reacted_tie_goes_to_newer_message(self):
		older = self._message(self.channel, creation="2031-03-01 10:00:00")
		newer = self._message(self.channel, creation="2031-04-01 10:00:00")
		for message in (older, newer):
			self._react(message, "🎉", owner=PERSON_A)
		self.assertEqual(build_user_stats(ME, YEAR)["most_reacted"]["message"], newer)

	def test_most_reacted_message_in_a_dm_has_no_channel_name(self):
		message = self._message(self._dm(ME, PERSON_A))
		self._react(message, "🎉", owner=PERSON_A)
		most_reacted = build_user_stats(ME, YEAR)["most_reacted"]
		self.assertIsNone(most_reacted["channel_name"])
		self.assertTrue(most_reacted["in_direct_message"])

	def test_most_reacted_reply_in_a_dm_thread_has_no_channel_name(self):
		parent = self._message(self._dm(ME, PERSON_A), owner=PERSON_A, is_thread=1)
		reply = self._message(self._channel(parent, is_thread=1), text="reply")
		self._react(reply, "🎉", owner=PERSON_A)
		most_reacted = build_user_stats(ME, YEAR)["most_reacted"]
		self.assertEqual(most_reacted["message"], reply)
		self.assertIsNone(most_reacted["channel_name"])
		self.assertTrue(most_reacted["in_direct_message"])

	def test_most_reacted_channel_message_is_not_in_a_dm(self):
		self._react(self._message(self.channel), "🎉", owner=PERSON_A)
		self.assertFalse(build_user_stats(ME, YEAR)["most_reacted"]["in_direct_message"])

	def test_channel_counts_thread_replies_and_reactions(self):
		parent = self._message(self.channel, owner=PERSON_A, is_thread=1)
		thread = self._channel(parent, is_thread=1)
		self._message(thread, text="reply")
		other = self._channel("recap-other")
		self._message(other, owner=PERSON_A)
		self._react(self._message(self.channel, owner=PERSON_A), owner=ME)
		stats = build_user_stats(ME, YEAR)
		self.assertEqual(stats["channels"][0]["count"], 2)
		self.assertFalse(stats["channels"][0]["private"])
		self.assertEqual([row["name"] for row in stats["channels"]], [self.channel])

	def _custom_emoji(self, image):
		frappe.get_doc(
			{"doctype": "Raven Custom Emoji", "emoji_name": frappe.generate_hash(length=8), "image": image}
		).insert()

	def test_most_reacted_reactions_every_emoji_and_custom_flag(self):
		message = self._message(self.channel, text="cheer me")
		self._message(self.channel, text="quiet")
		self._custom_emoji("/files/party.png")
		for emoji, owners in {
			"🎉": (ME, PERSON_A, PERSON_B, BOT),
			"👍": (PERSON_A, PERSON_B, BOT),
			"/files/party.png": (PERSON_A, PERSON_B),
			"😀": (ME,),
		}.items():
			for owner in owners:
				self._react(message, emoji, owner=owner, is_custom=int(emoji.startswith("/")))
		most_reacted = build_user_stats(ME, YEAR)["most_reacted"]
		self.assertEqual(most_reacted["message"], message)
		self.assertEqual(most_reacted["count"], 10)
		counts = [row["count"] for row in most_reacted["reactions"]]
		self.assertEqual(counts, [4, 3, 2, 1])
		self.assertEqual(sum(counts), most_reacted["count"])
		custom = [row for row in most_reacted["reactions"] if row["emoji"].startswith("/")]
		self.assertTrue(all(row["is_custom"] == 1 for row in custom))

	def test_most_reacted_leaves_out_reactions_of_a_deleted_custom_emoji(self):
		shown = self._message(self.channel, text="still shown")
		gone = self._message(self.channel, text="emoji gone")
		self._custom_emoji("/files/party.png")
		for owner in (PERSON_A, PERSON_B):
			self._react(shown, "/files/party.png", owner=owner, is_custom=1)
		self._react(shown, "👍", owner=ME)
		for owner in (ME, PERSON_A, PERSON_B, BOT):
			self._react(gone, "/files/deleted.png", owner=owner, is_custom=1)
		self._react(gone, "👍", owner=PERSON_A)
		most_reacted = build_user_stats(ME, YEAR)["most_reacted"]
		self.assertEqual(most_reacted["message"], shown)
		self.assertEqual(most_reacted["count"], 3)
		self.assertEqual([row["emoji"] for row in most_reacted["reactions"]], ["/files/party.png", "👍"])

	def test_most_reacted_keeps_a_standard_reaction_apart_from_a_custom_emoji_of_that_name(self):
		message = self._message(self.channel, text="cheer me")
		self._custom_emoji("/files/party.png")
		self._react(message, "party", owner=PERSON_A)
		self._react(message, "/files/party.png", owner=PERSON_B, is_custom=1, escaped="party")
		reactions = build_user_stats(ME, YEAR)["most_reacted"]["reactions"]
		self.assertEqual(
			{(row["emoji"], row["is_custom"]) for row in reactions}, {("party", 0), ("/files/party.png", 1)}
		)

	def test_most_reacted_reactions_tie_first_reacted_first(self):
		message = self._message(self.channel)
		self._react(message, "🎉", owner=PERSON_B, creation="2031-03-02 11:00:00")
		self._react(message, "👍", owner=PERSON_A, creation="2031-03-02 09:00:00")
		reactions = build_user_stats(ME, YEAR)["most_reacted"]["reactions"]
		self.assertEqual([row["emoji"] for row in reactions], ["👍", "🎉"])

	def test_most_reacted_ignores_system_messages_and_self_notes(self):
		system = self._message(self.channel, message_type="System")
		note = self._message(self._dm(ME, ME, is_self_message=1))
		real = self._message(self.channel)
		for message in (system, note):
			self._react(message, "🎉", owner=PERSON_A)
			self._react(message, "👍", owner=PERSON_B)
		self._react(real, "🎉", owner=PERSON_A)
		self.assertEqual(build_user_stats(ME, YEAR)["most_reacted"]["message"], real)

	def test_most_reacted_thread_reply_shows_parent_channel_name(self):
		parent = self._message(self.channel, owner=PERSON_A, is_thread=1)
		thread = self._channel(parent, is_thread=1)
		reply = self._message(thread, text="reply")
		self._react(reply, "🎉", owner=PERSON_A)
		most_reacted = build_user_stats(ME, YEAR)["most_reacted"]
		self.assertEqual(most_reacted["message"], reply)
		self.assertEqual(most_reacted["channel_name"], "recap-main")

	def _image(self, caption, creation="2031-03-01 10:00:00", channel=None, **fields):
		image = self._message(
			channel or self.channel,
			creation=creation,
			text=caption,
			message_type="Image",
			file="/files/recap.png",
			**fields,
		)
		self._react(image, "🎉", owner=PERSON_A)
		return image

	def _join(self, channel):
		return frappe.get_doc(
			{"doctype": "Raven Channel Member", "channel_id": channel, "user_id": ME}
		).insert()

	def _join_workspace(self):
		frappe.get_doc(
			{"doctype": "Raven Workspace Member", "workspace": self.workspace.name, "user": ME}
		).insert()

	def test_most_reacted_image_shows_its_picture_and_caption(self):
		self._join_workspace()
		# Without a caption, the upload leaves the file name in content.
		for caption, text, creation, fields in (
			("<p>Sunset</p>", "Sunset", "2031-03-01 10:00:00", {}),
			("", "", "2031-04-01 10:00:00", {"content": "IMG_1234.png"}),
		):
			image = self._image(caption, creation, **fields)
			most_reacted = build_user_stats(ME, YEAR)["most_reacted"]
			self.assertEqual(most_reacted["message"], image)
			self.assertEqual(most_reacted["file"], "/files/recap.png")
			self.assertEqual(most_reacted["text"], text)

	def test_most_reacted_image_hides_its_picture_after_leaving_a_private_channel(self):
		private = self._channel("recap-private", type="Private")
		member = self._join(private)
		self._image("<p>Sunset</p>", channel=private)
		frappe.delete_doc("Raven Channel Member", member.name)
		most_reacted = build_user_stats(ME, YEAR)["most_reacted"]
		self.assertIsNone(most_reacted["file"])
		self.assertEqual(most_reacted["text"], "Sunset")

	def test_most_reacted_image_shows_its_picture_in_a_public_channel_the_user_never_joined(self):
		self._join_workspace()
		self._image("<p>Sunset</p>", channel=self._channel("recap-public"))
		self.assertEqual(build_user_stats(ME, YEAR)["most_reacted"]["file"], "/files/recap.png")

	def test_most_reacted_file_message_shows_its_name_and_no_picture(self):
		self._join_workspace()
		message = self._message(
			self.channel, text="", message_type="File", file="/files/report.pdf", content="report.pdf"
		)
		self._react(message, "🎉", owner=PERSON_A)
		most_reacted = build_user_stats(ME, YEAR)["most_reacted"]
		self.assertIsNone(most_reacted["file"])
		self.assertEqual(most_reacted["text"], "report.pdf")

	def test_orphan_thread_is_not_a_top_channel(self):
		thread = self._channel("ghost-parent", is_thread=1)
		self._message(thread)
		self.assertEqual(build_user_stats(ME, YEAR)["channels"], [])

	def test_private_channel_and_private_workspace(self):
		private_channel = self._channel("secret", type="Private")
		self._message(private_channel)
		self.assertTrue(build_user_stats(ME, YEAR)["channels"][0]["private"])
		private_workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Recap Private", "type": "Private"}
		).insert()
		inside = self._channel("inside", workspace=private_workspace.name)
		for _ in range(3):
			self._message(inside)
		channel = build_user_stats(ME, YEAR)["channels"][0]
		self.assertEqual(channel["name"], inside)
		self.assertEqual(channel["type"], "Public")
		self.assertTrue(channel["private"])

	def test_orphan_thread_has_no_channel_name(self):
		parent = self._message(self.channel, is_thread=1)
		thread = self._channel(parent, is_thread=1)
		frappe.db.delete("Raven Message", {"name": parent})
		self.assertEqual(_display_channel(thread), {"channel_name": None, "in_direct_message": False})

	def test_user_with_no_activity(self):
		stats = build_user_stats(ME, YEAR)
		self.assertEqual(stats["your_messages"], 0)
		self.assertEqual(stats["people"], [])
		self.assertEqual(stats["channels"], [])
		self.assertIsNone(stats["most_reacted"])


class TestSiteStats(IntegrationTestCase):
	# Fixtures are shared with TestUserStats without inheriting its tests.
	_channel = TestUserStats._channel
	_dm = TestUserStats._dm
	_message = TestUserStats._message

	def setUp(self):
		TestUserStats.setUp(self)
		frappe.cache.delete_value(site_stats.cache_key(YEAR))

	def tearDown(self):
		frappe.cache.delete_value(site_stats.cache_key(YEAR))
		TestUserStats.tearDown(self)

	def _thread(self, parent_channel, replies=2, reply_owner=ME, **fields):
		"""A thread rooted in parent_channel with the given number of replies."""
		root = self._message(parent_channel, is_thread=1)
		frappe.get_doc(
			{
				"doctype": "Raven Channel",
				"channel_name": root,
				"type": "Private",
				"is_thread": 1,
				"workspace": frappe.db.get_value("Raven Channel", parent_channel, "workspace"),
				"is_dm_thread": frappe.db.get_value("Raven Channel", parent_channel, "is_direct_message"),
			}
		).insert()
		for _ in range(replies):
			self._message(root, owner=reply_owner, **fields)
		return root

	def test_total_counts_everything_human(self):
		dm = self._dm(ME, PERSON_A)
		private = self._channel("recap-private", type="Private")
		for channel in (self.channel, dm, private):
			self._message(channel)
		self._message(self.channel, is_bot_message=1)
		self._message(self.channel, message_type="System")
		self._message(self.channel, creation="2030-12-31 23:59:59")
		self.assertEqual(build_site_stats(YEAR)["total_messages"], 3)

	def test_qualifies_threshold(self):
		for total, expected in ((999, False), (1000, True)):
			with patch("raven.year_recap.site_stats.count_messages", return_value=total):
				self.assertEqual(build_site_stats(YEAR)["qualifies"], expected)

	def test_threads_shape_and_ordering(self):
		small = self._thread(self.channel, replies=1)
		big = self._thread(self.channel, replies=3, reply_owner=PERSON_A)
		threads = build_site_stats(YEAR)["threads"]
		self.assertEqual([row["thread"] for row in threads], [big, small])
		self.assertEqual(threads[0]["replies"], 3)
		self.assertEqual(threads[0]["channel_name"], "recap-main")
		self.assertEqual([p["user"] for p in threads[0]["participants"]], [PERSON_A])

	def test_threads_ignore_bot_replies_and_other_years(self):
		root = self._thread(self.channel, replies=1)
		self._message(root, is_bot_message=1)
		self._message(root, creation="2030-06-01 10:00:00")
		self.assertEqual(build_site_stats(YEAR)["threads"][0]["replies"], 1)

	def test_threads_exclude_private_channel_private_workspace_and_dm(self):
		public = self._thread(self.channel)
		self._thread(self._channel("recap-private", type="Private"))
		self._thread(self._dm(ME, PERSON_A))
		private_workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Recap Hidden", "type": "Private"}
		).insert()
		self._thread(self._channel("recap-hidden", workspace=private_workspace.name))
		threads = build_site_stats(YEAR)["threads"]
		self.assertEqual([row["thread"] for row in threads], [public])

	def test_cold_cache_enqueues_once_and_returns_none(self):
		with patch("frappe.enqueue") as enqueue:
			self.assertIsNone(get_site_stats(YEAR))
		enqueue.assert_called_once()
		kwargs = enqueue.call_args.kwargs
		self.assertEqual(kwargs["job_id"], f"raven_year_recap_site_{YEAR}")
		self.assertTrue(kwargs["deduplicate"])
		self.assertEqual(kwargs["year"], YEAR)

	def test_warm_cache_is_returned_without_enqueue(self):
		site_stats.refresh_site_stats(YEAR)
		with patch("frappe.enqueue") as enqueue:
			self.assertEqual(get_site_stats(YEAR)["total_messages"], 0)
		enqueue.assert_not_called()

	def test_stale_cache_is_served_while_it_rebuilds(self):
		site_stats.refresh_site_stats(YEAR)
		key = site_stats.cache_key(YEAR)
		two_days_ago = add_days(now_datetime(), -2).isoformat()
		frappe.cache.set_value(key, {**frappe.cache.get_value(key), "computed_on": two_days_ago})
		with patch("frappe.enqueue") as enqueue:
			self.assertEqual(get_site_stats(YEAR)["total_messages"], 0)
		enqueue.assert_called_once()

	def test_has_enough_messages_at_threshold_and_cached(self):
		frappe.cache.delete_value(site_stats.count_cache_key(YEAR))
		with patch.object(site_stats, "QUALIFY_THRESHOLD", 3):
			for _ in range(2):
				self._message(self.channel)
			self.assertFalse(has_enough_messages(YEAR))
			self._message(self.channel)
			# Cached False still counts as a hit.
			self.assertFalse(has_enough_messages(YEAR))
			frappe.cache.delete_value(site_stats.count_cache_key(YEAR))
			self.assertTrue(has_enough_messages(YEAR))
			self.assertEqual(frappe.cache.get_value(site_stats.count_cache_key(YEAR)), 1)
		frappe.cache.delete_value(site_stats.count_cache_key(YEAR))

	def test_thread_with_outdated_last_message_timestamp_still_counts(self):
		root = self._thread(self.channel, replies=2)
		frappe.db.set_value("Raven Channel", root, "last_message_timestamp", None)
		self.assertEqual([row["thread"] for row in build_site_stats(YEAR)["threads"]], [root])
		frappe.db.set_value("Raven Channel", root, "last_message_timestamp", "2020-01-01 00:00:00")
		self.assertEqual([row["thread"] for row in build_site_stats(YEAR)["threads"]], [root])

	def test_participants_are_the_most_active_repliers(self):
		root = self._thread(self.channel, replies=0)
		users = (PERSON_B,) * 4 + (PERSON_A,) * 3 + (ME, ME)
		for owner in users:
			self._message(root, owner=owner)
		self._message(root, owner=BOT)
		self._message(root, owner=BOT, is_bot_message=1)
		participants = build_site_stats(YEAR)["threads"][0]["participants"]
		self.assertEqual([p["user"] for p in participants], [PERSON_B, PERSON_A, ME])

	def test_no_thread_activity_returns_no_threads(self):
		self._message(self.channel)
		self.assertEqual(build_site_stats(YEAR)["threads"], [])

	def test_warm_site_stats_only_inside_window(self):
		with patch("raven.year_recap.site_stats.enqueue_site_stats") as enqueue:
			with patch("raven.year_recap.site_stats.recap_today", return_value=date(YEAR, 6, 1)):
				warm_site_stats()
			enqueue.assert_not_called()
			with patch("raven.year_recap.site_stats.recap_today", return_value=date(YEAR, 12, 26)):
				warm_site_stats()
			enqueue.assert_called_once_with(YEAR)

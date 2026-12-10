from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from raven.year_recap.shared_stats import shared_images, shared_links
from raven.year_recap.window import year_bounds

EXTRA_TEST_RECORD_DEPENDENCIES = ["User", "Raven User"]

ME = "test@example.com"
# A year no other test writes to.
YEAR = 2031
WINDOW = year_bounds(YEAR)


class TestSharedStats(IntegrationTestCase):
	def setUp(self):
		# Inserting messages would write them into the site's search index; a rollback can't undo that.
		self.no_indexing = patch("frappe.search.sqlite_search.update_doc_index")
		self.no_indexing.start()
		frappe.get_doc("User", ME).add_roles("Raven User")
		frappe.set_user("Administrator")
		workspace = frappe.get_doc(
			{"doctype": "Raven Workspace", "workspace_name": "Shared Workspace", "type": "Public"}
		).insert()
		self.workspace = workspace.name
		self.workspace_member = frappe.get_doc(
			{"doctype": "Raven Workspace Member", "workspace": self.workspace, "user": ME}
		).insert()
		self.channel = self._channel("shared-main")
		frappe.clear_cache()

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		self.no_indexing.stop()
		frappe.clear_cache()

	def _channel(self, name, join=True, **fields):
		doc = {
			"doctype": "Raven Channel",
			"channel_name": name,
			"type": "Public",
			"workspace": self.workspace,
		}
		channel = frappe.get_doc({**doc, **fields}).insert()
		if join:
			self._join(channel.name)
		return channel.name

	def _join(self, channel):
		return frappe.get_doc(
			{"doctype": "Raven Channel Member", "channel_id": channel, "user_id": ME}
		).insert()

	def _image(self, channel=None, **fields):
		return self._message(channel, message_type="Image", **fields)

	def _react(self, message, owner):
		reaction = frappe.get_doc(
			{
				"doctype": "Raven Message Reaction",
				"message": message,
				"channel_id": frappe.db.get_value("Raven Message", message, "channel_id"),
				"reaction": "👍",
				"reaction_escaped": "1f44d",
			}
		).insert()
		frappe.db.set_value(
			"Raven Message Reaction", reaction.name, "owner", owner, update_modified=False
		)

	def _message(
		self,
		channel=None,
		creation="2031-03-01 10:00:00",
		message_type="Text",
		file="/files/photo.png",
		**fields,
	):
		doc = {
			"doctype": "Raven Message",
			"channel_id": channel or self.channel,
			"message_type": message_type,
			"text": "hello",
		}
		if message_type == "Image":
			doc["file"] = file
			fields = {"image_width": "300", "image_height": "300", **fields}
		name = frappe.get_doc(doc).insert().name
		values = {"creation": creation, "owner": ME, **fields}
		frappe.db.set_value("Raven Message", name, values, update_modified=False)
		return name

	def _link_message(self, providers):
		name = self._message()
		frappe.db.delete("Raven Message Links", {"parent": name})
		for index, provider in enumerate(providers):
			frappe.get_doc(
				{
					"doctype": "Raven Message Links",
					"parent": name,
					"parenttype": "Raven Message",
					"parentfield": "links_table",
					"idx": index + 1,
					"url": f"https://example.com/{index}",
					"provider": provider,
				}
			).insert()
		return name

	def _legacy_message(self, text):
		name = self._message()
		frappe.db.delete("Raven Message Links", {"parent": name})
		frappe.db.set_value("Raven Message", name, "links", text, update_modified=False)
		return name

	def test_images_count_only_image_messages_in_the_year(self):
		self._message(message_type="Image")
		self._message(message_type="Image", creation="2030-03-01 10:00:00")
		self._message()
		self.assertEqual(shared_images(ME, WINDOW)["count"], 1)

	def test_image_picks_carry_their_fields(self):
		name = self._message(message_type="Image")
		image = shared_images(ME, WINDOW)["picks"][0]
		self.assertEqual(image, {"message": name, "file": "/files/photo.png"})

	def test_image_picks_list_a_public_channel_the_user_never_joined(self):
		image = self._image(self._channel("shared-public", join=False))
		self.assertEqual([row["message"] for row in shared_images(ME, WINDOW)["picks"]], [image])

	def test_image_picks_skip_a_private_channel_the_user_left(self):
		private = self._channel("shared-private", type="Private", join=False)
		member = self._join(private)
		self._image()
		self._image(private)
		frappe.delete_doc("Raven Channel Member", member.name)
		images = shared_images(ME, WINDOW)
		self.assertEqual(images["count"], 2)
		self.assertEqual(len(images["picks"]), 1)

	def test_image_picks_skip_a_public_channel_after_leaving_the_workspace(self):
		self._image()
		frappe.delete_doc("Raven Workspace Member", self.workspace_member.name)
		images = shared_images(ME, WINDOW)
		self.assertEqual(images["count"], 1)
		self.assertEqual(images["picks"], [])

	def test_image_picks_in_a_thread_follow_its_parent_channel(self):
		parent = self._message(is_thread=1)
		image = self._image(self._channel(parent, join=False, is_thread=1))
		self.assertEqual([row["message"] for row in shared_images(ME, WINDOW)["picks"]], [image])

	def test_image_picks_skip_a_thread_in_a_private_channel_the_user_is_not_in(self):
		private = self._channel("shared-private", type="Private", join=False)
		parent = self._message(private, is_thread=1)
		self._image(self._channel(parent, join=False, is_thread=1))
		self.assertEqual(shared_images(ME, WINDOW)["picks"], [])

	def _picks(self):
		return [row["message"] for row in shared_images(ME, WINDOW)["picks"]]

	def test_a_photo_ranks_ahead_of_a_newer_screenshot(self):
		photo = self._image(file="/files/a.jpg", creation="2031-03-01 10:00:00")
		screenshot = self._image(file="/files/b.png", creation="2031-04-01 10:00:00")
		self.assertEqual(self._picks(), [photo, screenshot])

	def test_the_photo_extension_check_ignores_case(self):
		screenshot = self._image(file="/files/b.png", creation="2031-04-01 10:00:00")
		photo = self._image(file="/files/a.JPG", creation="2031-03-01 10:00:00")
		self.assertEqual(self._picks(), [photo, screenshot])

	def test_a_reaction_from_another_person_lifts_an_image(self):
		older = self._image(creation="2031-03-01 10:00:00")
		newer = self._image(creation="2031-04-01 10:00:00")
		self._react(older, "other@example.com")
		self.assertEqual(self._picks(), [older, newer])

	def test_the_owners_own_reaction_does_not_count(self):
		older = self._image(creation="2031-03-01 10:00:00")
		newer = self._image(creation="2031-04-01 10:00:00")
		self._react(older, ME)
		self.assertEqual(self._picks(), [newer, older])

	def test_reactors_are_capped_at_five_and_tie_with_a_photo(self):
		popular = self._image(creation="2031-03-01 10:00:00")
		for index in range(6):
			self._react(popular, f"other{index}@example.com")
		photo = self._image(file="/files/a.jpg", creation="2031-04-01 10:00:00")
		self.assertEqual(self._picks(), [photo, popular])

	def test_at_most_two_picks_share_a_day(self):
		photos = [
			self._image(file="/files/a.jpg", creation=f"2031-03-01 1{hour}:00:00") for hour in range(3)
		]
		screenshot = self._image(creation="2031-04-01 10:00:00")
		self.assertEqual(self._picks(), [photos[2], photos[1], screenshot])

	def test_images_that_do_not_fit_a_tile_are_left_out(self):
		fits = self._image()
		self._image(image_width="400", image_height="149")
		self._image(image_width="1000", image_height="300")
		self._image(image_width=None, image_height=None)
		self._image(image_width="", image_height="")
		self.assertEqual(self._picks(), [fits])

	def test_picks_are_capped_at_five(self):
		for day in range(1, 8):
			self._image(creation=f"2031-03-0{day} 10:00:00")
		self.assertEqual(len(self._picks()), 5)

	def test_a_big_image_leads_and_the_rest_keep_order(self):
		first = self._image(file="/files/a.jpg", creation="2031-05-01 10:00:00")
		big = self._image(
			file="/files/b.jpg", creation="2031-04-01 10:00:00", image_width="800", image_height="600"
		)
		last = self._image(creation="2031-03-01 10:00:00")
		self.assertEqual(self._picks(), [big, first, last])

	def test_an_unreadable_channel_is_skipped_and_the_next_image_takes_its_place(self):
		private = self._channel("shared-private", type="Private", join=False)
		self._image(private, file="/files/a.jpg", creation="2031-05-01 10:00:00")
		readable = self._image(creation="2031-03-01 10:00:00")
		self.assertEqual(self._picks(), [readable])

	def test_links_group_by_provider(self):
		self._link_message(["YouTube"] * 3 + ["GitHub"] * 2 + ["Other"] * 4)
		links = shared_links(ME, WINDOW)
		self.assertEqual(links["count"], 9)
		self.assertEqual(
			links["sites"], [{"provider": "YouTube", "count": 3}, {"provider": "GitHub", "count": 2}]
		)
		self.assertEqual(links["others"], 4)

	def test_links_fall_back_to_legacy_text(self):
		self._legacy_message("https://youtu.be/x|https://example.com")
		links = shared_links(ME, WINDOW)
		self.assertEqual(links["sites"], [{"provider": "YouTube", "count": 1}])
		self.assertEqual(links["others"], 1)

	def test_links_to_raven_itself_are_left_out(self):
		self._link_message(["YouTube", "Raven Link", "Raven Link"])
		links = shared_links(ME, WINDOW)
		self.assertEqual(links["count"], 1)
		self.assertEqual(links["sites"], [{"provider": "YouTube", "count": 1}])
		self.assertEqual(links["others"], 0)

	def test_only_links_to_raven_itself_returns_none(self):
		self._link_message(["Raven Link"])
		self.assertIsNone(shared_links(ME, WINDOW))

	def test_legacy_text_may_be_newline_joined(self):
		self._legacy_message("https://youtu.be/x\nhttps://example.com\n")
		links = shared_links(ME, WINDOW)
		self.assertEqual(links["sites"], [{"provider": "YouTube", "count": 1}])
		self.assertEqual(links["others"], 1)

	def test_legacy_links_to_raven_itself_are_left_out(self):
		with patch(
			"raven.year_recap.shared_stats.detect_provider", side_effect=["Raven Link", "GitHub"]
		):
			self._legacy_message("https://a.example/x|https://github.com/x")
			links = shared_links(ME, WINDOW)
		self.assertEqual(links, {"count": 1, "sites": [{"provider": "GitHub", "count": 1}], "others": 0})

	def test_legacy_text_is_ignored_when_rows_exist(self):
		name = self._link_message(["YouTube", "Other"])
		frappe.db.set_value(
			"Raven Message", name, "links", "https://youtu.be/x|https://example.com", update_modified=False
		)
		self.assertEqual(shared_links(ME, WINDOW)["count"], 2)

	def test_blank_provider_counts_as_other(self):
		self._link_message([""])
		self.assertEqual(shared_links(ME, WINDOW), {"count": 1, "sites": [], "others": 1})

	def test_null_and_blank_providers_are_one_other_group(self):
		name = self._link_message(["", ""])
		null_row = frappe.get_all("Raven Message Links", {"parent": name}, pluck="name", order_by="idx")[
			1
		]
		frappe.db.set_value("Raven Message Links", null_row, "provider", None)
		self.assertEqual(shared_links(ME, WINDOW), {"count": 2, "sites": [], "others": 2})

	def test_other_and_blank_providers_add_up(self):
		name = self._link_message(["Other", "Other", "", "", "GitHub"])
		rows = frappe.get_all("Raven Message Links", {"parent": name}, pluck="name", order_by="idx")
		frappe.db.set_value("Raven Message Links", rows[3], "provider", None)
		self.assertEqual(
			shared_links(ME, WINDOW),
			{"count": 5, "sites": [{"provider": "GitHub", "count": 1}], "others": 4},
		)

	def test_sites_are_capped_at_four_and_ties_break_by_name(self):
		self._link_message(["Zoom", "Vimeo", "Loom", "GitHub", "Figma", "Reddit"])
		sites = shared_links(ME, WINDOW)["sites"]
		self.assertEqual([site["provider"] for site in sites], ["Figma", "GitHub", "Loom", "Reddit"])
		self.assertEqual(shared_links(ME, WINDOW)["others"], 2)

	def test_nothing_shared_returns_none(self):
		self._message()
		self.assertIsNone(shared_images(ME, WINDOW))
		self.assertIsNone(shared_links(ME, WINDOW))

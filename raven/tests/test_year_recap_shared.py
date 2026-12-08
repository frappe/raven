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
		self.channel = self._channel("shared-main")
		frappe.clear_cache()

	def tearDown(self):
		frappe.db.rollback()
		frappe.set_user("Administrator")
		self.no_indexing.stop()
		frappe.clear_cache()

	def _channel(self, name):
		channel = frappe.get_doc(
			{
				"doctype": "Raven Channel",
				"channel_name": name,
				"type": "Public",
				"workspace": self.workspace,
			}
		).insert()
		self._join(channel.name)
		return channel.name

	def _join(self, channel):
		frappe.get_doc(
			{"doctype": "Raven Channel Member", "channel_id": channel, "user_id": ME}
		).insert()

	def _message(self, channel=None, creation="2031-03-01 10:00:00", message_type="Text", **fields):
		doc = {
			"doctype": "Raven Message",
			"channel_id": channel or self.channel,
			"message_type": message_type,
			"text": "hello",
		}
		if message_type == "Image":
			doc["file"] = "/files/photo.png"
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

	def test_recent_images_carry_their_fields(self):
		name = self._message(message_type="Image", blurhash="LEHV6n")
		image = shared_images(ME, WINDOW)["recent"][0]
		self.assertEqual(image, {"message": name, "file": "/files/photo.png", "blurhash": "LEHV6n"})

	def test_recent_images_skip_channels_the_user_left(self):
		left = self._channel("shared-left")
		self._message(message_type="Image")
		self._message(left, message_type="Image")
		frappe.db.delete("Raven Channel Member", {"channel_id": left, "user_id": ME})
		images = shared_images(ME, WINDOW)
		self.assertEqual(images["count"], 2)
		self.assertEqual(len(images["recent"]), 1)

	def test_recent_images_are_newest_first_and_capped(self):
		for day in range(1, 8):
			self._message(message_type="Image", creation=f"2031-03-0{day} 10:00:00")
		recent = shared_images(ME, WINDOW)["recent"]
		created = [
			frappe.db.get_value("Raven Message", image["message"], "creation") for image in recent
		]
		self.assertEqual(len(recent), 5)
		self.assertEqual(created, sorted(created, reverse=True))
		self.assertEqual(str(created[0]), "2031-03-07 10:00:00")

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

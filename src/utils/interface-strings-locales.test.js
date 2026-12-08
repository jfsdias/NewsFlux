import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import Polyglot from "node-polyglot"

const phrases = JSON.parse(readFileSync(new URL("../locales/en-US.json", import.meta.url), "utf8"))
const polyglot = new Polyglot({ locale: "en-US", phrases })

const lookup = (dotted) => {
  let node = phrases
  for (const part of dotted.split(".")) {
    node = node?.[part]
  }
  return node
}

test("keys localized for Smart Views, lightbox and remaining hard-coded strings exist", () => {
  for (const key of [
    "actions.close",
    "settings.back_to",
    "settings.section_data",
    "settings.data_actions_note",
    "settings.clear_positions_label",
    "settings.clear_positions_title",
    "settings.clear_positions_content",
    "settings.clear_positions_confirm",
    "settings.learn_from_reading_off",
    "settings.learn_from_reading_no_data",
    "settings.learn_from_reading_sources",
    "sidebar.context_menu.open_category",
    "article_list.resume_list_position",
    "about.based_on",
    "article_images.preview_image_named",
    "article_images.preview_image_numbered",
    "article_images.lightbox_previous",
    "article_images.lightbox_next",
    "article_images.lightbox_zoom_in",
    "article_images.lightbox_zoom_out",
    "article_images.lightbox_enter_fullscreen",
    "article_images.lightbox_exit_fullscreen",
  ]) {
    assert.equal(typeof lookup(key), "string", key)
    assert.ok(lookup(key).length > 0, key)
  }
})

test("every smart_views string is a non-empty English phrase", () => {
  for (const [key, value] of Object.entries(phrases.smart_views)) {
    assert.equal(typeof value, "string", key)
    assert.ok(value.trim().length > 0, key)
  }
})

test("parameterised strings carry the placeholders their callers pass", () => {
  assert.match(phrases.settings.back_to, /%\{name\}/u)
  assert.match(phrases.article_images.preview_image_named, /%\{name\}/u)
  assert.match(phrases.article_images.preview_image_numbered, /%\{index\}/u)
  assert.match(phrases.smart_views.active_region, /%\{name\}/u)
  assert.match(phrases.smart_views.saved_named, /%\{name\}/u)
  assert.match(phrases.smart_views.unavailable_feed, /%\{id\}/u)
  assert.match(phrases.smart_views.sort_newest, /%\{field\}/u)
})

test("source count pluralises for one source and for many", () => {
  assert.equal(polyglot.t("settings.learn_from_reading_sources", { smart_count: 1 }), "1 source")
  assert.equal(polyglot.t("settings.learn_from_reading_sources", { smart_count: 3 }), "3 sources")
})

test("the lightbox and image labels render with their interpolations", () => {
  assert.equal(polyglot.t("article_images.preview_image_numbered", { index: 2 }), "Preview image 2")
  assert.equal(
    polyglot.t("article_images.preview_image_named", { name: "A red bridge" }),
    "Preview image: A red bridge",
  )
  assert.equal(polyglot.t("settings.back_to", { name: "Settings" }), "Back to Settings")
})

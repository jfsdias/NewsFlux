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
    "appearance.section_bottom_bar",
    "appearance.bottom_bar_title",
    "appearance.bottom_bar_description",
    "appearance.bottom_bar_max_hint",
    "appearance.bottom_bar_min_hint",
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

test("polyglot with locale pt-BR pluralises 0 as plural (only 1 is singular)", () => {
  // The interface sets polyglot's locale to the file name "pt-BR". Polyglot maps that to the
  // german plural rule (n !== 1 -> plural), so 0 picks the plural segment — the capitalized
  // one in label keys — while 1 picks the singular. (A lowercase "pt-br" would map to the
  // french rule and treat 0 as singular; the locale we publish is "pt-BR".)
  const ptPhrases = JSON.parse(
    readFileSync(new URL("../locales/pt-BR.json", import.meta.url), "utf8"),
  )
  const ptPolyglot = new Polyglot({ locale: "pt-BR", phrases: ptPhrases })

  assert.equal(ptPolyglot.t("sources.unread_count", { smart_count: 0 }), "0 notícias não lidas")
  assert.equal(ptPolyglot.t("sources.unread_count", { smart_count: 1 }), "1 notícia não lida")
  assert.equal(ptPolyglot.t("sources.unread_count", { smart_count: 5 }), "5 notícias não lidas")
  // Label keys keep their capitalization: the plural segment is the capitalized one.
  assert.equal(ptPolyglot.t("feed_table.health_disabled", { smart_count: 0 }), "Desativadas")
  assert.equal(ptPolyglot.t("feed_table.health_disabled", { smart_count: 1 }), "Desativada")
  assert.equal(ptPolyglot.t("feed_table.health_disabled", { smart_count: 2 }), "Desativadas")
})

// The thing a reader follows is a "source" ("fonte") on every screen. "Feed" is only the technical
// address, or what is missing when a website has none.
const FEED_ADDRESS_KEYS = [
  "discover.no_feed_body",
  "discover.no_feed_title",
  "feed_table.modal_edit_feed_feed_url_label",
  "feed_table.modal_edit_feed_feed_url_placeholder",
  "feed_table.modal_edit_feed_submit_error",
  "feed_table.table_url",
  "main.add_feed_discover_no_results",
  "main.add_feed_modal_feed_url_label",
  "main.add_feed_modal_feed_url_placeholder",
  "main.add_feed_url_empty",
  "search.type_feed_url",
  "source_recommendations.copy_instructions",
  "source_recommendations.copy_url",
  "source_recommendations.scope",
  "sources.attention.edit_url",
  "sources.attention.edit_url_label",
  "sources.attention.error.gone",
  "sources.attention.error.invalid_feed",
  "sources.attention.result_still_error",
]

for (const locale of ["en-US", "pt-BR"]) {
  test(`${locale} says "feed" only for the technical address, never for a source`, () => {
    const strings = JSON.parse(
      readFileSync(new URL(`../locales/${locale}.json`, import.meta.url), "utf8"),
    )
    const found = []
    const visit = (node, path) => {
      for (const [key, value] of Object.entries(node)) {
        const keyPath = path ? `${path}.${key}` : key
        if (typeof value === "object") {
          visit(value, keyPath)
        } else if (/\bfeeds?\b/iu.test(value.replaceAll(/%\{\w+\}/gu, ""))) {
          found.push(keyPath)
        }
      }
    }
    visit(strings, "")

    assert.deepEqual(found.toSorted(), FEED_ADDRESS_KEYS)
  })
}

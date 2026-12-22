import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// The starred feature speaks one vocabulary everywhere: action "Save", reverse action
// "Remove from Saved", state "Saved", place "Saved" (pt-BR: "Salvar", "Remover dos salvos",
// "Salvo"/"Salva", "Salvos"). These tests fail if an old word (Star, Starred, Unstar,
// "Save for later" and the pt-BR equivalents) returns in a locale VALUE. Locale keys,
// routes, setting values and %{interpolation} tokens are not prose and are not scanned.

const readLocale = (name) =>
  JSON.parse(readFileSync(new URL(`../locales/${name}.json`, import.meta.url), "utf8"))

const flatten = (object, prefix = "", out = {}) => {
  for (const [key, value] of Object.entries(object)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === "object" && !Array.isArray(value)) {
      flatten(value, path, out)
    } else {
      out[path] = value
    }
  }
  return out
}

// Strip %{token} interpolations: they are data placeholders (e.g. %{starred} counts), not words.
const prose = (value) => String(value).replaceAll(/%\{[^}]+\}/g, "")

const FORBIDDEN = {
  "en-US": [
    [/\bstar\b/i, "star"],
    [/\bstars\b/i, "stars"],
    [/\bstarred\b/i, "starred"],
    [/\bstarring\b/i, "starring"],
    [/\bunstar\w*/i, "unstar…"],
    [/save for later/i, "save for later"],
    [/remove from later/i, "remove from later"],
    [/removed from later/i, "removed from later"],
    [/saved for later/i, "saved for later"],
    [/open later list/i, "open later list"],
    [/\blater\b/i, "later"],
  ],
  "pt-BR": [
    [/favorit\w*/i, "favorit…"],
    [/estrel\w*/i, "estrel…"],
    [/salvar para depois/i, "salvar para depois"],
    [/ler depois/i, "ler depois"],
    [/\bdepois\b/i, "depois"],
  ],
}

// Explicit allow-list: the only values that may still carry a forbidden word, and why.
const ALLOW_LIST = {
  "en-US": {
    // The one sanctioned cross-reference: Saved stories are Miniflux's starred entries.
    "about.saved_note": ["starred"],
    // %{starred} is an interpolation token in the recommendation reason; prose is clean.
    "source_recommendations.reason": ["starred"],
    // "try again later" is a time adverb, not the Later action.
    "actions.copy_failed": ["later"],
    "actions.mark_as_read_error": ["later"],
    "actions.mark_as_unread_error": ["later"],
    "actions.star_error": ["later"],
    "actions.unstar_error": ["later"],
    "actions.fetched_content_error": ["later"],
    "actions.saved_to_third-party_services_error": ["later"],
    "content.mark_as_read_error": ["later"],
    "settings.notifications_test_error": ["later"],
    "settings.learn_from_reading_reset_error": ["later"],
    "settings.your_reading_error": ["later"],
    "settings.your_reading_export_error": ["later"],
    "sources.attention.error.rate_limited": ["later"],
    "sources.attention.error.server_error": ["later"],
  },
  "pt-BR": {
    // The one sanctioned cross-reference: Saved stories are Miniflux's starred entries.
    "about.saved_note": ["estreladas"],
    // "depois" as a time adverb ("afterwards"), not the Later action.
    "article_list.mark_all_as_read_position_help": ["depois"],
    "article_list.mark_all_as_read_move_hint": ["depois"],
    "article_intelligence.guide_use_body": ["depois"],
    "article_intelligence.litellm_migration_fact_after": ["Depois"],
    "article_intelligence.shortcut_not_opened": ["depois"],
    "feed_table.filter_rules_helper": ["depois"],
    "mutes.permanent_note": ["depois"],
    "settings.mark_all_read_jump_to_next_label": ["depois"],
    "settings.mark_all_read_jump_to_next_description": ["depois"],
    "settings.post_login_page_description": ["depois"],
    "settings.settings_import_description": ["depois"],
    "settings.your_reading_empty": ["depois"],
    "source_recommendations.copy_instructions": ["depois"],
  },
}

for (const locale of ["en-US", "pt-BR"]) {
  test(`${locale}: no old star/later vocabulary returns in any locale value`, () => {
    const values = flatten(readLocale(locale))
    const allowed = ALLOW_LIST[locale]
    const offenders = []
    for (const [key, value] of Object.entries(values)) {
      for (const [pattern, word] of FORBIDDEN[locale]) {
        const match = prose(value).match(pattern)
        if (match && (allowed[key] ?? []).includes(match[0])) {
          continue
        }
        if (match) {
          offenders.push(`${key}: ${JSON.stringify(match[0])} in ${JSON.stringify(value)}`)
        }
      }
    }
    assert.deepEqual(offenders, [], `${locale} still uses old words:\n${offenders.join("\n")}`)
  })
}

test("every allow-listed key exists and matches its allowed word", () => {
  for (const locale of ["en-US", "pt-BR"]) {
    const values = flatten(readLocale(locale))
    for (const [key, words] of Object.entries(ALLOW_LIST[locale])) {
      assert.ok(key in values, `${locale}:${key} missing`)
      for (const word of words) {
        assert.ok(
          String(values[key]).match(new RegExp(word, "i")),
          `${locale}:${key} no longer contains ${word}`,
        )
      }
    }
  }
})

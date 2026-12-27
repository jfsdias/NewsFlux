/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import { FEED_TRIAGE_LOCALES, FEED_TRIAGE_STRINGS, feedTriageT } from "./strings.js"

test("copy exists in PT-BR, EN and ES with identical keys", () => {
  assert.deepEqual([...FEED_TRIAGE_LOCALES], ["pt-BR", "en-US", "es-ES"])
  const reference = FEED_TRIAGE_STRINGS["en-US"]
  for (const locale of ["pt-BR", "es-ES"]) {
    const strings = FEED_TRIAGE_STRINGS[locale]
    assert.deepEqual(Object.keys(strings).toSorted(), Object.keys(reference).toSorted(), locale)
    for (const [key, value] of Object.entries(strings)) {
      assert.equal(typeof value, "string", `${locale}.${key}`)
      assert.ok(value.trim().length > 0, `${locale}.${key}`)
      // No reference to a time of day in any language.
      assert.doesNotMatch(
        value,
        /\b(manhã|mañana|morning|noon|evening|tarde|night|noite)\b/i,
        `${locale}.${key}`,
      )
    }
  }
})

test("feedTriageT interpolates params and falls back per language family", () => {
  assert.equal(
    feedTriageT("repeated_toggle", { locale: "pt-BR", params: { count: 3 } }),
    "+3 repetidas",
  )
  assert.equal(
    feedTriageT("repeated_toggle", { locale: "en-US", params: { count: 1 } }),
    "+1 repeats",
  )
  assert.equal(feedTriageT("repeated_hide", { locale: "es-ES" }), "Contraer repetidas")
  assert.equal(feedTriageT("repeated_hide", { locale: "es-MX" }), "Contraer repetidas")
  assert.equal(feedTriageT("repeated_hide", { locale: "pt-BR" }), "Recolher repetidas")
  assert.equal(feedTriageT("repeated_hide"), "Collapse repeats")
})

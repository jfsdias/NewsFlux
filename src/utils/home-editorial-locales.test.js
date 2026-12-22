import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const sectionLabels = {
  "en-US": {
    highlights: "Highlights",
    recent: "Latest",
    infoLabel: "Why these stories?",
    info: "Sources you save stories from can influence secondary Highlights and Latest. The lead story stays freshness-driven. All and Unread remain chronological.",
  },
}

test("Home editorial section headings are translated in every shipped locale", () => {
  for (const [locale, expected] of Object.entries(sectionLabels)) {
    const phrases = JSON.parse(
      readFileSync(new URL(`../locales/${locale}.json`, import.meta.url), "utf8"),
    )
    assert.equal(phrases.home_page.section_highlights, expected.highlights, `${locale} highlights`)
    assert.equal(phrases.home_page.section_recent, expected.recent, `${locale} recent`)
    assert.equal(
      phrases.home_page.personalization_info_label,
      expected.infoLabel,
      `${locale} personalization label`,
    )
    assert.equal(phrases.home_page.personalization_info, expected.info, `${locale} explanation`)
  }
})

// Essentials covers a rolling 24-hour window (home-story-window.js), not the calendar day, so its
// text says "last 24 hours" and never "today".
test("Essentials text describes the last 24 hours, not today", () => {
  const phrases = JSON.parse(
    readFileSync(new URL("../locales/en-US.json", import.meta.url), "utf8"),
  )
  const essentials = [
    ...Object.entries(phrases.home_intelligence),
    ...Object.entries(phrases.home_page).filter(([key]) => key.startsWith("essentials")),
  ]
  for (const [key, text] of essentials) {
    assert.doesNotMatch(text, /\btoday/iu, key)
  }
  assert.match(phrases.home_intelligence.switch_description, /last 24 hours/u)
  assert.match(phrases.home_page.essentials_info_1, /last 24 hours/u)
})

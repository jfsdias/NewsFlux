/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import test from "node:test"

import Polyglot from "node-polyglot"

import getDuplicateToggleLabel from "./duplicate-toggle-label.js"

const localesDir = new URL("../locales/", import.meta.url)
const loadPolyglot = (locale) =>
  new Polyglot({
    locale,
    phrases: JSON.parse(readFileSync(new URL(`${locale}.json`, localesDir), "utf8")),
  })

test("the duplicates toggle label agrees in number with the hidden count", () => {
  const polyglot = loadPolyglot("en-US")
  assert.equal(
    getDuplicateToggleLabel(polyglot, { hidden: 1, expanded: false }),
    "Show 1 duplicate",
  )
  assert.equal(getDuplicateToggleLabel(polyglot, { hidden: 1, expanded: true }), "Hide 1 duplicate")
  assert.equal(
    getDuplicateToggleLabel(polyglot, { hidden: 2, expanded: false }),
    "Show 2 duplicates",
  )
  assert.equal(
    getDuplicateToggleLabel(polyglot, { hidden: 5, expanded: true }),
    "Hide 5 duplicates",
  )
})

test("every shipped locale has singular and plural forms for the duplicates toggle", () => {
  const locales = readdirSync(localesDir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.replace(/\.json$/u, ""))
  assert.ok(locales.length > 0)
  for (const locale of locales) {
    const phrases = JSON.parse(readFileSync(new URL(`${locale}.json`, localesDir), "utf8"))
    for (const key of ["show_duplicates", "hide_duplicates"]) {
      const phrase = phrases.article_list?.[key]
      assert.equal(typeof phrase, "string", `${locale} article_list.${key}`)
      assert.match(phrase, /%\{smart_count\}/u, `${locale} article_list.${key}`)
      assert.match(phrase, /\|\|\|\|/u, `${locale} article_list.${key} has plural forms`)
    }
  }
})

/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import test from "node:test"

import Polyglot from "node-polyglot"

const localesDir = new URL("../locales/", import.meta.url)
const loadPolyglot = (locale) =>
  new Polyglot({
    locale,
    phrases: JSON.parse(readFileSync(new URL(`${locale}.json`, localesDir), "utf8")),
  })

test("the pill counts sources in both languages", () => {
  for (const [locale, one, two] of [
    ["en-US", "Also in 1 source", "Also in 2 sources"],
    ["pt-BR", "Também em 1 fonte", "Também em 2 fontes"],
  ]) {
    const polyglot = loadPolyglot(locale)
    assert.equal(polyglot.t("article_card.also_in_sources", { smart_count: 1 }), one)
    assert.equal(polyglot.t("article_card.also_in_sources", { smart_count: 2 }), two)
  }
})

test("every shipped locale has singular and plural forms for the sources pill", () => {
  const locales = readdirSync(localesDir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.replace(/\.json$/u, ""))
  assert.ok(locales.length > 0)
  for (const locale of locales) {
    const phrases = JSON.parse(readFileSync(new URL(`${locale}.json`, localesDir), "utf8"))
    for (const key of ["also_in_sources"]) {
      const phrase = phrases.article_card?.[key]
      assert.equal(typeof phrase, "string", `${locale} article_card.${key}`)
      assert.match(phrase, /%\{smart_count\}/u, `${locale} article_card.${key}`)
      assert.match(phrase, /\|\|\|\|/u, `${locale} article_card.${key} has plural forms`)
    }
  }
})

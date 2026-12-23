/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import { sortMixedLanguageArray } from "./locales.js"

test("names that start with an accent stay in alphabetical order", () => {
  const names = [
    "Zero Hora",
    "Época",
    "日本経済新聞",
    "Folha",
    "Última Hora",
    "2 Minutos",
    "Diário",
  ]
  assert.deepEqual(
    sortMixedLanguageArray(names, (name) => name, "pt-BR"),
    ["2 Minutos", "Diário", "Época", "Folha", "Última Hora", "Zero Hora", "日本経済新聞"],
  )
})

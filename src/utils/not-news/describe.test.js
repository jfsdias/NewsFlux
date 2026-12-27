import assert from "node:assert/strict"
import { test } from "node:test"

import { describeReason, originalWords } from "./describe.js" // eslint-disable-line import/extensions
import { detectNotNews } from "./detect.js" // eslint-disable-line import/extensions

test("a reason quotes the title as the title writes it", () => {
  assert.equal(
    originalWords("Confira os números da LOTOFÁCIL, concurso 3592", "lotofacil"),
    "LOTOFÁCIL",
  )
  assert.equal(originalWords("Wireless earbuds are 45% off today only", "45% off"), "45% off")
  assert.equal(originalWords("“Dupla Sena”: veja o resultado", "dupla sena"), "Dupla Sena")
  assert.equal(originalWords("Another title", "mega-sena"), "mega-sena")
  assert.equal(originalWords(undefined, "mega-sena"), "mega-sena")
})

test("the other reasons say what the site itself says", () => {
  const polyglot = { t: (key, { value }) => `${key}|${value}` }
  const entry = { title: "Um título", tags: ["Conteúdo de marca"], url: "https://site.example/a/1" }
  const [reason] = detectNotNews(entry).reasons
  assert.equal(describeReason(reason, entry, polyglot), "not_news.reasons.tag|Conteúdo de marca")
})

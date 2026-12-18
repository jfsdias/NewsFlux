/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  foldText,
  normalizeTitleKey,
  plainText,
  titleTokens,
  tokenDice,
  wordCount,
} from "./normalize.js"

test("foldText casefolds, strips accents and collapses whitespace", () => {
  assert.equal(foldText("  URGENTE:temporal de Chuvas   "), "urgente:temporal de chuvas")
  assert.equal(foldText("VÍDEO ímã café"), "video ima cafe")
  assert.equal(foldText("Año 2026"), "ano 2026")
  assert.equal(foldText(null), "")
})

test("normalizeTitleKey strips editorial prefixes in PT and EN", () => {
  assert.equal(
    normalizeTitleKey("AO VIVO: Chuva forte atinge a cidade"),
    "chuva forte atinge a cidade",
  )
  assert.equal(normalizeTitleKey("[URGENTE] Incêndio em galpão"), "incendio em galpao")
  assert.equal(
    normalizeTitleKey("ATUALIZADO | Banco do Japão sobe taxa"),
    "banco do japao sobe taxa",
  )
  assert.equal(normalizeTitleKey("VÍDEO: bastidores da entrevista"), "bastidores da entrevista")
  assert.equal(normalizeTitleKey("BREAKING: earthquake hits coast"), "earthquake hits coast")
  assert.equal(
    normalizeTitleKey("WATCH | Markets rally after decision"),
    "markets rally after decision",
  )
  assert.equal(normalizeTitleKey("LIVE: election results liveblog"), "election results liveblog")
  assert.equal(normalizeTitleKey("UPDATE: Storm causes outages"), "storm causes outages")
  assert.equal(normalizeTitleKey("EXCLUSIVO: bastidores"), "bastidores")
  // Stacked markers are removed one per pass.
  assert.equal(normalizeTitleKey("URGENTE: AO VIVO: nevou"), "nevou")
  // A marker in the middle of the title is not a prefix.
  assert.equal(normalizeTitleKey("Cidade vive momento histórico"), "cidade vive momento historico")
  // A bracket that is not one of the markers stays.
  assert.equal(
    normalizeTitleKey("[FOTOS] Galeria mostra a cidade"),
    "[fotos] galeria mostra a cidade",
  )
})

test("normalizeTitleKey strips site suffixes that match the feed title or host", () => {
  const siteNames = ["G1", "example.com"]
  assert.equal(normalizeTitleKey("Chuva forte - G1", siteNames), "chuva forte")
  assert.equal(normalizeTitleKey("Chuva forte | G1", siteNames), "chuva forte")
  assert.equal(normalizeTitleKey("Storm hits coast | example.com", siteNames), "storm hits coast")
  // A suffix that is not the site name stays: it may be part of the story.
  assert.equal(
    normalizeTitleKey("Presidente fala sobretaxes - O Globo", siteNames),
    "presidente fala sobretaxes - o globo",
  )
  assert.equal(
    normalizeTitleKey("Meeting with PM - Reuters", ["reuters.com"]),
    "meeting with pm - reuters",
  )
})

test("normalizeTitleKey returns empty for a title that is only a marker", () => {
  assert.equal(normalizeTitleKey("[AO VIVO]"), "")
})

test("titleTokens drops stop words and short tokens; tokenDice measures overlap", () => {
  const tokensA = titleTokens(normalizeTitleKey("The bank raises interest rates in Brazil"))
  assert.deepEqual(tokensA, ["bank", "raises", "interest", "rates", "brazil"])
  assert.equal(tokenDice([], []), 0)
  assert.equal(tokenDice(["a", "b"], ["a", "b"]), 1)
  assert.equal(tokenDice(["a", "b"], ["c", "d"]), 0)
  assert.ok(tokenDice(["bank", "rates"], ["bank", "cut"]) === (2 * 1) / 4)
})

test("plainText strips tags, scripts and entities; wordCount counts words", () => {
  const html =
    "<p>Olá <b>mundo</b> &amp; <a href='x'>café</a></p><script>var x=1;</script><style>.a{}</style><p>2026</p>"
  assert.equal(plainText(html), "Olá mundo & café 2026")
  assert.equal(plainText(""), "")
  assert.equal(wordCount("um dois três 4"), 4)
  assert.equal(wordCount(""), 0)
})

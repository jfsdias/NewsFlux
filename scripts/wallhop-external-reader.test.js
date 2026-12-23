import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8")

test("Reader exposes explicit WallHop external action only for safe URLs", async () => {
  const source = await read("src/components/Article/ActionButtons.jsx")
  const topBar = await read("src/components/Article/ReaderTopBar.jsx")
  assert.match(source, /wallhopExternalActionUrl\(activeContent\?\.url\)/u)
  assert.match(topBar, /wallhopExternalUrl && \(/u)
  assert.match(topBar, /key="open-with-wallhop"/u)
  assert.match(topBar, /onClick=\{handleOpenViaWallhop\}/u)
})

test("opening external WallHop requires explicit consent and no referrer", async () => {
  const source = await read("src/components/Article/ActionButtons.jsx")
  assert.match(
    source,
    /globalThis\.confirm\(polyglot\.t\("article_card\.wallhop_external_consent"\)\)/u,
  )
  assert.match(source, /globalThis\.open\(wallhopExternalUrl, "_blank", "noopener,noreferrer"\)/u)
  const topBar = await read("src/components/Article/ReaderTopBar.jsx")
  assert.doesNotMatch(source, /useEffect\([^)]*wallhopExternalUrl/su)
  assert.doesNotMatch(topBar, /useEffect\([^)]*wallhopExternalUrl/su)
})

test("external WallHop action and consent are localized in every shipped locale", async () => {
  for (const locale of ["en-US"]) {
    const phrases = JSON.parse(await read(`src/locales/${locale}.json`))
    for (const key of ["open_with_wallhop", "wallhop_external_consent"]) {
      assert.equal(typeof phrases.article_card?.[key], "string", `${locale} missing ${key}`)
      assert.ok(phrases.article_card[key].trim(), `${locale} empty ${key}`)
    }
  }
})

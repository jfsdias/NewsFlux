import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Node's direct unit runner requires the extension. */
import {
  isSavedLinksHolder,
  SAVED_LINKS_FEED_URL,
  savedLinkTitle,
  sharedLinkHost,
  sharedTitleText,
} from "./saved-links.js"
/* eslint-enable import/extensions */

test("the holder is the source whose feed address is the public saved-links feed", () => {
  assert.equal(SAVED_LINKS_FEED_URL.endsWith("/public/saved-links.xml"), true)
  assert.equal(isSavedLinksHolder({ feed_url: SAVED_LINKS_FEED_URL }), true)
  assert.equal(isSavedLinksHolder({ feed_url: "https://example.org/rss" }), false)
  assert.equal(isSavedLinksHolder({}), false)
  assert.equal(isSavedLinksHolder(null), false)
})

test("the share's title is plain text cut to 300 characters", () => {
  assert.equal(sharedTitleText("  Hello   world  "), "Hello world")
  assert.equal(sharedTitleText("line one\nline two\ttab"), "line one line two tab")
  assert.equal(sharedTitleText("<b>bold</b> &amp; more"), "<b>bold</b> &amp; more")
  assert.equal(sharedTitleText(null), "")
  assert.equal(sharedTitleText(), "")
  assert.equal(sharedTitleText("x".repeat(400)).length, 300)
  assert.equal(sharedTitleText(`  ${"y".repeat(400)}`), "y".repeat(300))
  // Whole characters only: the 300th is an emoji of two halves.
  assert.equal(sharedTitleText(`${"y".repeat(299)}😀 tail`), `${"y".repeat(299)}😀`)
})

test("an address is no title: it is taken out, and with nothing left the host and path serve", () => {
  const url = "https://example.org/a?x=1"
  assert.equal(sharedTitleText(url, url), "")
  assert.equal(sharedTitleText("HTTPS://Example.org/a?x=1", url), "")
  assert.equal(sharedTitleText(`Read this: ${url}`, url), "Read this:")
  assert.equal(
    sharedTitleText("See https://example.org/b", url),
    "See https://example.org/b",
    "another address is part of the title",
  )
  assert.equal(savedLinkTitle(url, url), "example.org/a")
  assert.equal(savedLinkTitle("https://example.org", "https://example.org/"), "example.org")
})

test("without a share title the story is called by host and path, no scheme, no query", () => {
  assert.equal(savedLinkTitle("", "https://example.org/a/b?x=1#frag"), "example.org/a/b")
  // eslint-disable-next-line unicorn/prefer-https -- HTTP is a supported share scheme.
  assert.equal(savedLinkTitle(null, "http://example.org:8080/"), "example.org:8080")
  assert.equal(savedLinkTitle(" ".repeat(3), "https://example.org"), "example.org")
  assert.equal(savedLinkTitle("A shared page", "https://example.org/a"), "A shared page")
  assert.equal(savedLinkTitle("x".repeat(500), "https://example.org/a").length, 300)
})

test("the sheet shows the host of the shared address", () => {
  // eslint-disable-next-line unicorn/prefer-https -- HTTP is a supported share scheme.
  assert.equal(sharedLinkHost("http://Shared.Example.org:443/a"), "shared.example.org:443")
  // eslint-disable-next-line unicorn/prefer-https -- HTTP is a supported share scheme.
  assert.equal(sharedLinkHost("http://example.org:8080/a"), "example.org:8080")
  assert.equal(sharedLinkHost("not a url"), "")
})

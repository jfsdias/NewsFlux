/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import { canonicalUrl } from "./canonical-url.js"

test("canonicalUrl strips tracking parameters, amp variants, www, fragment and trailing slash", () => {
  const cases = [
    // [input, expected]
    ["https://Example.COM/News/Story?id=7", "https://example.com/News/Story?id=7"],
    ["https://www.example.com/news/story/", "https://example.com/news/story"],
    [
      "https://example.com/news/story?utm_source=rss&utm_medium=feed&id=7",
      "https://example.com/news/story?id=7",
    ],
    ["https://example.com/news/story?id=7&fbclid=IwAR123", "https://example.com/news/story?id=7"],
    [
      "https://example.com/news/story?id=7&gclid=abc&ref=twitter",
      "https://example.com/news/story?id=7",
    ],
    ["https://example.com/news/story?amp=1&id=7", "https://example.com/news/story?id=7"],
    ["https://example.com/news/story?outputType=amp&id=7", "https://example.com/news/story?id=7"],
    ["https://example.com/amp/news/story", "https://example.com/news/story"],
    ["https://example.com/news/story/amp/", "https://example.com/news/story"],
    ["https://example.com/news/story#section-2", "https://example.com/news/story"],
    ["https://example.com/news/story/?utm_campaign=x", "https://example.com/news/story"],
    // Remaining parameters are kept, sorted: same article with reordered params is one URL.
    ["https://example.com/s?b=2&a=1&utm_source=x", "https://example.com/s?a=1&b=2"],
    ["https://example.com/s?a=1&b=2", "https://example.com/s?a=1&b=2"],
    // A non-amp outputType is real content and stays.
    ["https://example.com/s?outputType=xml&id=3", "https://example.com/s?id=3&outputType=xml"],
    // Root path stays the root.
    ["https://example.com/?utm_source=rss", "https://example.com/"],
    // Case of the host only, not of the path.
    ["https://EXAMPLE.com/Path/Story", "https://example.com/Path/Story"],
  ]
  for (const [input, expected] of cases) {
    assert.equal(canonicalUrl(input), expected, input)
  }
})

test("canonicalUrl returns null for unusable values", () => {
  for (const value of [
    undefined,
    null,
    "",
    " ".repeat(3),
    "not a url",
    "ftp://example.com/x",
    "javascript:alert(1)",
  ]) {
    assert.equal(canonicalUrl(value), null, String(value))
  }
})

test("canonicalUrl treats republished variants as one URL", () => {
  const variants = [
    "https://example.com/news/story?id=7",
    "https://www.example.com/news/story/?id=7&utm_source=feed&fbclid=abc",
    "https://example.com/amp/news/story?id=7&ref=x#top",
    "https://example.com/news/story?outputType=amp&id=7",
    // eslint-disable-next-line unicorn/prefer-https -- the scheme is kept: http and https are different canonical keys
    "http://example.com/news/story?id=7",
  ]
  const canonical = new Set(variants.slice(0, 4).map((value) => canonicalUrl(value)))
  assert.equal(canonical.size, 1)
  // http vs https are different origins for the canonical key only when the spec says so; here the
  // scheme is kept, so the http variant is a different key.
  assert.notEqual(canonicalUrl(variants[4]), [...canonical][0])
})

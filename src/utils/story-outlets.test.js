/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import test from "node:test"

import { countOutlets, outletOf } from "./story-outlets.js"

test("outletOf reads the hostname whatever the scheme, port or path", () => {
  assert.equal(outletOf({ siteUrl: "https://example.test/world", feedId: 1 }), "example.test")
  assert.equal(
    outletOf({ siteUrl: "https://example.test:8080/a/b?x=1", feedId: 2 }),
    "example.test",
  )
  assert.equal(outletOf({ siteUrl: "https://sub.example.test", feedId: 3 }), "sub.example.test")
})

test("outletOf strips only a leading www", () => {
  assert.equal(outletOf({ siteUrl: "https://www.example.test", feedId: 1 }), "example.test")
  assert.equal(outletOf({ siteUrl: "https://www.example.test", feedId: 1 }), "example.test")
  assert.equal(outletOf({ siteUrl: "https://www2.example.test", feedId: 1 }), "www2.example.test")
  assert.equal(outletOf({ siteUrl: "https://a.www.example.test", feedId: 1 }), "a.www.example.test")
})

test("outletOf falls back to the feed when the site is missing or invalid", () => {
  assert.equal(outletOf({ siteUrl: null, feedId: 7 }), "feed:7")
  assert.equal(outletOf({ siteUrl: "", feedId: 7 }), "feed:7")
  assert.equal(outletOf({ siteUrl: " ".repeat(3), feedId: 7 }), "feed:7")
  assert.equal(outletOf({ siteUrl: "not a url", feedId: 7 }), "feed:7")
  assert.equal(outletOf({ siteUrl: "https://", feedId: 7 }), "feed:7")
  assert.equal(outletOf({ feedId: 7 }), "feed:7")
  assert.equal(outletOf({}), "feed:undefined")
  assert.equal(outletOf(), "feed:undefined")
})

test("countOutlets counts distinct outlets: two feeds of one site are one", () => {
  assert.equal(
    countOutlets([
      { siteUrl: "https://www.example.test/world", feedId: 1 },
      { siteUrl: "https://example.test/tech", feedId: 2 },
      { siteUrl: "https://b.test", feedId: 3 },
    ]),
    2,
  )
  assert.equal(
    countOutlets([
      { siteUrl: null, feedId: 4 },
      { siteUrl: null, feedId: 5 },
      { siteUrl: null, feedId: 6 },
    ]),
    3,
  )
  assert.equal(countOutlets([{ siteUrl: "https://a.test", feedId: 1 }]), 1)
  assert.equal(countOutlets([]), 0)
  assert.equal(countOutlets(null), 0)
  // A siteless feed never merges with a site's outlet.
  assert.equal(
    countOutlets([
      { siteUrl: "https://example.test", feedId: 1 },
      { siteUrl: null, feedId: 2 },
    ]),
    2,
  )
})

import assert from "node:assert/strict"
import test from "node:test"

/* eslint-disable import/extensions -- Node's direct unit runner requires the extension */
import describeFeedError from "./feed-error-copy.js"

const keyOf = (message) => describeFeedError(message).key

test("access errors are recognised by status code or wording", () => {
  assert.equal(keyOf("Unable to fetch feed: Status code 401"), "access_denied")
  assert.equal(keyOf("403 Forbidden"), "access_denied")
  assert.equal(keyOf("Access denied by origin"), "access_denied")
})

test("missing and moved feeds", () => {
  assert.equal(keyOf("Unable to fetch feed: 404 Not Found"), "gone")
  assert.equal(keyOf("Status code 410"), "gone")
  assert.equal(keyOf("the resource is gone"), "gone")
})

test("network failures are reported as unreachable", () => {
  assert.equal(
    keyOf('Get "https://feed.example.invalid/rss": dial tcp: i/o timeout'),
    "unreachable",
  )
  assert.equal(keyOf("lookup feed.example.invalid: no such host"), "unreachable")
  assert.equal(keyOf("context deadline exceeded (Client.Timeout exceeded)"), "unreachable")
  assert.equal(keyOf("read: connection reset by peer"), "unreachable")
})

test("certificate problems win over the network wording around them", () => {
  assert.equal(
    keyOf("Get https://x.example.invalid: x509: certificate signed by unknown authority"),
    "tls",
  )
  assert.equal(keyOf("tls: failed to verify certificate"), "tls")
})

test("parse problems, rate limits and server errors", () => {
  assert.equal(keyOf("XML syntax error on line 3"), "invalid_feed")
  assert.equal(keyOf("This feed contains invalid markup"), "invalid_feed")
  assert.equal(keyOf("Unable to parse the document"), "invalid_feed")
  assert.equal(keyOf("Status code 429 Too Many Requests"), "rate_limited")
  assert.equal(keyOf("Status code 503 Service Unavailable"), "server_error")
  assert.equal(keyOf("502 Bad Gateway"), "server_error")
})

test("a number inside a URL or port is not read as a status code", () => {
  assert.equal(keyOf("Get https://example.invalid/articles/404/feed: something odd"), "generic")
  assert.equal(keyOf("https://example.invalid:5001/rss broke"), "generic")
  assert.equal(keyOf("item 4040 of 5000 failed"), "generic")
})

test("unknown, empty and non-string messages fall back to the generic copy", () => {
  assert.equal(keyOf("Something nobody has seen before"), "generic")
  for (const value of ["", " ".repeat(3), null, undefined, 42, {}, []]) {
    assert.deepEqual(describeFeedError(value), { key: "generic", details: "" })
  }
})

test("hostile text is neutralised: control characters, markup and size", () => {
  const hostile = `<script>alert(1)</script>\u0000\u001B[31m‮${"A".repeat(5000)}`
  const { details } = describeFeedError(hostile)
  assert.equal(details.includes("\u0000"), false)
  assert.equal(details.includes("\u001B"), false)
  assert.ok(details.length <= 501)
  // The markup is returned as plain text for React to escape, never interpreted here.
  assert.ok(details.startsWith("<script>"))
  assert.equal(keyOf("x".repeat(100_000)), "generic")
})

test("line breaks and runs of spaces collapse", () => {
  assert.equal(describeFeedError("  a\n\n b\t\tc  ").details, "a b c")
})

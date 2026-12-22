import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions -- Node ESM tests require explicit extension.
import sharedUrl from "./shared-url.js"

const read = (fields) => sharedUrl(new URLSearchParams(fields))

test("Android share fields prefer url, then text, then title", () => {
  const url = "https://example.org/a(b)"
  // eslint-disable-next-line unicorn/prefer-https -- HTTP is a supported share scheme.
  const title = "http://example.net"
  const text = `Read (https://example.com/rss). ${title}`
  assert.equal(read({ url, text, title }), url)
  assert.equal(read({ url: "ftp://example.com", text, title }), "https://example.com/rss")
  assert.equal(read({ text: "https://me:pass@example.net https://%", title }), title)
  assert.equal(read({ text: "javascript:alert(1) data:text/plain,hello" }), "")
  assert.equal(read({ text: `${url}, later` }), url)
  assert.equal(read({}), "")
  const limit = url.padEnd(2048, "x")
  assert.equal(read({ url: limit }), limit)
  assert.equal(read({ url: `${limit}x` }), "")
})

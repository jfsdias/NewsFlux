/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  getTriageReview,
  normalizeTriageReviewResponse,
  TRIAGE_REVIEW_ENDPOINT,
  TRIAGE_REVIEW_TITLE_MAX_CHARS,
  triageReviewEndpoint,
  truncateTitleForReview,
} from "./review.js"

const okResponse = (body) => ({ ok: true, status: 200, json: async () => body })

test("the endpoint is gated by the same build flag as /v1/rank and /v1/near-duplicates", () => {
  assert.equal(triageReviewEndpoint("1"), TRIAGE_REVIEW_ENDPOINT)
  assert.equal(triageReviewEndpoint("0"), null)
  assert.equal(triageReviewEndpoint(), null)
  assert.equal(triageReviewEndpoint("1", "/custom"), "/custom")
})

test("the request carries only id, feed_id, kind, title and pair_title", async () => {
  let sent = null
  const fetchImpl = async (url, init) => {
    sent = { url, body: JSON.parse(init.body), headers: init.headers }
    return okResponse({ available: true, verdicts: [], reason_code: null, persistent_state: false })
  }
  const items = [
    {
      id: "pair:1:2",
      feed_id: 10,
      kind: "dup_pair",
      title: "Rate held",
      pair_title: "Rate held again",
    },
  ]
  const result = await getTriageReview(items, {
    fetchImpl,
    auth: { token: "k", server: "https://m.example" },
  })
  assert.equal(sent.url, TRIAGE_REVIEW_ENDPOINT)
  assert.deepEqual(sent.body, { items })
  assert.equal(sent.headers["X-Miniflux-API-Key"], "k")
  assert.equal(sent.headers["X-NewsFlux-Miniflux-Server"], "https://m.example")
  assert.equal(result.available, true)
  assert.deepEqual(result.verdicts, [])
  assert.equal(result.reasonCode, null)
})

test("verdicts are normalized and strict about shapes", () => {
  const normalized = normalizeTriageReviewResponse({
    available: true,
    verdicts: [
      { id: "pair:5:9", kind: "dup_pair", verdict: "confirm", signals: ["same_event", 7] },
    ],
    reason_code: "GATEWAY_UNREACHABLE",
    persistent_state: false,
  })
  assert.deepEqual(normalized.verdicts, [
    { id: "pair:5:9", kind: "dup_pair", verdict: "confirm", signals: ["same_event"] },
  ])
  assert.equal(normalized.reasonCode, "GATEWAY_UNREACHABLE")

  for (const bad of [
    {
      available: true,
      verdicts: [{ id: "pair:5:9", kind: "dup_pair", verdict: "maybe" }],
      persistent_state: false,
    },
    {
      available: true,
      verdicts: [{ id: 1, kind: "other", verdict: "confirm" }],
      persistent_state: false,
    },
    {
      available: true,
      verdicts: [{ id: 1, kind: "clickbait", verdict: "confirm" }],
      persistent_state: false,
    },
    {
      available: true,
      verdicts: [{ id: -1, kind: "dup_pair", verdict: "confirm" }],
      persistent_state: false,
    },
    {
      available: true,
      verdicts: [{ id: "pair:5:5", kind: "dup_pair", verdict: "confirm" }],
      persistent_state: false,
    },
    { available: true, verdicts: [], persistent_state: true },
    { nope: true },
  ]) {
    assert.throws(() => normalizeTriageReviewResponse(bad), TypeError)
  }
})

test("available:false is a normal answer, HTTP errors throw, >40 items throw", async () => {
  const unavailable = await getTriageReview(
    [{ id: "pair:1:2", feed_id: 1, kind: "dup_pair", title: "T", pair_title: "T2" }],
    {
      fetchImpl: async () =>
        okResponse({
          available: false,
          verdicts: [],
          reason_code: "TRIAGE_LLM_NOT_CONFIGURED",
          persistent_state: false,
        }),
      auth: { token: "k", server: "https://m.example" },
    },
  )
  assert.equal(unavailable.available, false)
  assert.equal(unavailable.reasonCode, "TRIAGE_LLM_NOT_CONFIGURED")

  await assert.rejects(
    () =>
      getTriageReview(
        [{ id: "pair:1:2", feed_id: 1, kind: "dup_pair", title: "T", pair_title: "T2" }],
        {
          fetchImpl: async () => ({ ok: false, status: 503 }),
          auth: { token: "k", server: "https://m.example" },
        },
      ),
    /HTTP 503/,
  )
  await assert.rejects(
    () =>
      getTriageReview(
        Array.from({ length: 41 }, (_, i) => ({
          id: `pair:${i + 1}:${i + 100}`,
          feed_id: 1,
          kind: "dup_pair",
          title: "T",
          pair_title: "T2",
        })),
        {
          fetchImpl: async () => okResponse({}),
          auth: { token: "k", server: "https://m.example" },
        },
      ),
    /40/,
  )
  await assert.rejects(
    () =>
      getTriageReview(
        [{ id: "pair:1:2", feed_id: 1, kind: "dup_pair", title: "T", pair_title: "T2" }],
        {
          fetchImpl: async () => okResponse({}),
        },
      ),
    /API key/,
  )
  await assert.rejects(
    () =>
      getTriageReview([{ id: 1, feed_id: 1, kind: "other", title: "T" }], {
        fetchImpl: async () => okResponse({}),
        auth: { token: "k", server: "https://m.example" },
      }),
    TypeError,
  )
})

test("truncateTitleForReview caps at 300 chars on a word boundary", () => {
  assert.equal(truncateTitleForReview("short title"), "short title")
  assert.equal(
    truncateTitleForReview("x".repeat(TRIAGE_REVIEW_TITLE_MAX_CHARS)).length,
    TRIAGE_REVIEW_TITLE_MAX_CHARS,
  )
  // over the cap and cut mid-word -> back to the last whitespace inside the window
  const words = Array.from({ length: 80 }, (_, i) => `word${i}`) // 6-char words
  const long = words.join(" ")
  assert.ok(long.length > TRIAGE_REVIEW_TITLE_MAX_CHARS)
  const cut = truncateTitleForReview(long)
  assert.ok(cut.length <= TRIAGE_REVIEW_TITLE_MAX_CHARS)
  assert.ok(
    !cut.endsWith("word") || cut.length === TRIAGE_REVIEW_TITLE_MAX_CHARS,
    "no partial word",
  )
  assert.equal(cut, long.slice(0, cut.length))
  assert.ok(
    /\s$/u.test(long[cut.length] ?? " ") ||
      long[cut.length] === undefined ||
      cut.length === TRIAGE_REVIEW_TITLE_MAX_CHARS,
  )
  // a title whose cap lands exactly on a boundary is cut cleanly at the cap
  const exact = `${"a".repeat(TRIAGE_REVIEW_TITLE_MAX_CHARS - 1)} bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`
  const exactCut = truncateTitleForReview(exact)
  assert.ok(exactCut.length <= TRIAGE_REVIEW_TITLE_MAX_CHARS)
  assert.ok(exact.startsWith(exactCut))
  // no whitespace in the window -> hard cut at the cap
  const noSpaces = "z".repeat(TRIAGE_REVIEW_TITLE_MAX_CHARS + 50)
  assert.equal(truncateTitleForReview(noSpaces), "z".repeat(TRIAGE_REVIEW_TITLE_MAX_CHARS))
  // idempotent
  assert.equal(truncateTitleForReview(cut), cut)
})

test("truncateTitleForReview counts code points, so an emoji is never split by the cap", () => {
  // 299 ASCII chars + one emoji = 300 code points but 301 UTF-16 units. The old UTF-16 length
  // check saw 301 > 300 and slice(0, 300) cut the emoji's surrogate pair in half, sending the
  // server a lone surrogate. The cap is 300 code points (like the server's Python len), so the
  // title fits and is returned whole.
  const fits = `${"a".repeat(TRIAGE_REVIEW_TITLE_MAX_CHARS - 1)}😀`
  assert.equal([...fits].length, TRIAGE_REVIEW_TITLE_MAX_CHARS)
  assert.ok(fits.length > TRIAGE_REVIEW_TITLE_MAX_CHARS, "the UTF-16 length really is over the cap")
  assert.equal(truncateTitleForReview(fits), fits, "returned whole: 300 code points fit the cap")

  // Over the cap with an emoji straddling it: the cut must land on a code-point (and grapheme)
  // boundary, never inside the pair.
  const over = `${"a".repeat(TRIAGE_REVIEW_TITLE_MAX_CHARS - 1)}😀 tail words here`
  const cut = truncateTitleForReview(over)
  assert.ok([...cut].length <= TRIAGE_REVIEW_TITLE_MAX_CHARS, "at most 300 code points")
  assert.ok(
    [...cut].every((point) => {
      const code = point.codePointAt(0)
      return code < 0xd8_00 || code > 0xdf_ff
    }),
    "no lone surrogate in the result",
  )
  assert.ok(over.startsWith(cut), "the cut is a prefix")

  // A multi-code-point grapheme (ZWJ family emoji) at the cap is not split either.
  const family = "👨‍👩‍👧‍👦" // 7 code points, one grapheme
  const withFamily = `${"b".repeat(TRIAGE_REVIEW_TITLE_MAX_CHARS - 3)}${family} more words`
  const cutFamily = truncateTitleForReview(withFamily)
  assert.ok([...cutFamily].length <= TRIAGE_REVIEW_TITLE_MAX_CHARS)
  assert.ok(
    !cutFamily.includes("‍") || cutFamily.endsWith(family) || !cutFamily.includes("👨‍"),
    "the ZWJ sequence is kept whole or dropped whole",
  )
  assert.ok(
    [...cutFamily].every((point) => {
      const code = point.codePointAt(0)
      return code < 0xd8_00 || code > 0xdf_ff
    }),
    "no lone surrogate around the family emoji",
  )
  // idempotent on emoji titles too
  assert.equal(truncateTitleForReview(cutFamily), cutFamily)
})

test("getTriageReview truncates titles and pair titles before sending", async () => {
  let sent = null
  const fetchImpl = async (url, init) => {
    sent = JSON.parse(init.body)
    return okResponse({ available: true, verdicts: [], reason_code: null, persistent_state: false })
  }
  const longTitle = `${"palavra ".repeat(60)}fim` // > 300 chars
  const longPair = `${"outra ".repeat(60)}fim`
  const items = [
    { id: "pair:2:3", feed_id: 10, kind: "dup_pair", title: longTitle, pair_title: longPair },
  ]
  await getTriageReview(items, { fetchImpl, auth: { token: "k", server: "https://m.example" } })
  for (const item of sent.items) {
    assert.ok(item.title.length <= TRIAGE_REVIEW_TITLE_MAX_CHARS, "title truncated on the wire")
    assert.ok(!item.title.includes("fim"), "cut back to a word boundary, not mid-word")
    assert.ok(item.pair_title.length <= TRIAGE_REVIEW_TITLE_MAX_CHARS)
    assert.ok(!item.pair_title.includes("fim"), "pair_title cut back to a word boundary")
  }
  // short titles pass through untouched
  let sent2 = null
  await getTriageReview(
    [{ id: "pair:1:2", feed_id: 1, kind: "dup_pair", title: "Short", pair_title: "Short 2" }],
    {
      fetchImpl: async (url, init) => {
        sent2 = JSON.parse(init.body)
        return okResponse({
          available: true,
          verdicts: [],
          reason_code: null,
          persistent_state: false,
        })
      },
      auth: { token: "k", server: "https://m.example" },
    },
  )
  assert.deepEqual(sent2.items, [
    { id: "pair:1:2", feed_id: 1, kind: "dup_pair", title: "Short", pair_title: "Short 2" },
  ])
})

test("an empty item list never hits the network", async () => {
  let called = false
  const result = await getTriageReview([], {
    fetchImpl: async () => {
      called = true
      return okResponse({})
    },
    auth: { token: "k", server: "https://m.example" },
  })
  assert.equal(called, false)
  assert.equal(result.available, false)
})

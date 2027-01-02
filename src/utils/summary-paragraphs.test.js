/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test, { after } from "node:test"

// eslint-disable-next-line import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

import {
  computeStoryFingerprint,
  doesSummaryMatchStory,
  extractStoryParagraphs,
  findArticleParagraphElement,
  loadStorySummarySnapshot,
  peekCachedStorySummarySnapshot,
  resolveStorySummarySnapshot,
} from "./summary-paragraphs.js"

const FIXTURE_CASES = JSON.parse(
  readFileSync(
    new URL(
      "../../services/article_intel_summary/tests/snapshot_paragraphs_fixture.json",
      import.meta.url,
    ),
    "utf8",
  ),
)

const dom = await createDomHarness()
after(() => dom.close())

const mountBody = (html) => {
  const body = document.createElement("div")
  body.className = "article-body"
  body.innerHTML = html
  document.body.replaceChildren(body)
  return body
}

test("shared paragraph fixture matches Python paragraphs and SHA-256 fingerprints", async () => {
  assert.ok(FIXTURE_CASES.length >= 10)
  for (const item of FIXTURE_CASES) {
    const paragraphs = extractStoryParagraphs(item.content_html)
    assert.deepEqual(paragraphs, item.paragraphs, `paragraphs mismatch for ${item.name}`)

    const fingerprint = await computeStoryFingerprint({
      entryId: item.entry_id,
      userId: item.user_id,
      title: item.title,
      contentHtml: item.content_html,
      paragraphs,
    })
    assert.equal(fingerprint, item.content_fingerprint, `fingerprint mismatch for ${item.name}`)

    const snapshot = await resolveStorySummarySnapshot({
      entryId: item.entry_id,
      userId: item.user_id,
      title: item.title,
      contentHtml: item.content_html,
    })
    assert.deepEqual(snapshot, {
      paragraphs: item.paragraphs,
      contentFingerprint: item.content_fingerprint,
    })
  }
})

test("fingerprint matching approves only matching stories and rejects changed, v1, or missing ones", async () => {
  const sample = FIXTURE_CASES[0]
  const screen = await resolveStorySummarySnapshot({
    entryId: sample.entry_id,
    userId: sample.user_id,
    title: sample.title,
    contentHtml: sample.content_html,
  })
  assert.equal(
    doesSummaryMatchStory(
      { schema_version: "2", provenance: { content_fingerprint: sample.content_fingerprint } },
      screen.contentFingerprint,
    ),
    true,
  )
  assert.equal(
    doesSummaryMatchStory(
      { schema_version: "1", provenance: { content_fingerprint: sample.content_fingerprint } },
      screen.contentFingerprint,
    ),
    true,
  )
  assert.equal(
    doesSummaryMatchStory({ schema_version: "1", provenance: {} }, screen.contentFingerprint),
    false,
  )
  assert.equal(
    doesSummaryMatchStory(
      { schema_version: "2", provenance: { content_fingerprint: "0".repeat(64) } },
      screen.contentFingerprint,
    ),
    false,
  )

  const fetched = await resolveStorySummarySnapshot({
    entryId: sample.entry_id,
    userId: sample.user_id,
    title: sample.title,
    contentHtml: `${sample.content_html}<p>Full text fetched later.</p>`,
  })
  assert.equal(
    doesSummaryMatchStory(
      { schema_version: "2", provenance: { content_fingerprint: sample.content_fingerprint } },
      fetched.contentFingerprint,
    ),
    false,
  )
})

test("findArticleParagraphElement finds folded text, handles repeated texts by occurrence, and returns null when missing", () => {
  const html =
    "<p>First   \n  paragraph.</p>" +
    "<p>Repeated line.</p>" +
    "<figure><figcaption>Harbour at dawn.</figcaption></figure>" +
    '<p>See <a href="https://example.invalid">this notice</a>.</p>' +
    "<p>Repeated line.</p>"
  const paragraphs = extractStoryParagraphs(html)
  const body = mountBody(html)

  const first = findArticleParagraphElement(body, paragraphs, "p1")
  assert.equal(first, body.querySelector("p"))

  const firstRepeat = findArticleParagraphElement(body, paragraphs, "p2")
  assert.equal(firstRepeat, body.querySelectorAll("p")[1])

  // p3 came from <figcaption>, not a <p> in .article-body -> no link.
  assert.equal(findArticleParagraphElement(body, paragraphs, "p3"), null)

  // p4 has inline <a> before punctuation.
  assert.equal(findArticleParagraphElement(body, paragraphs, "p4"), body.querySelectorAll("p")[2])

  // p5 is the second "Repeated line." -> matches the 2nd <p> with that text.
  assert.equal(findArticleParagraphElement(body, paragraphs, "p5"), body.querySelectorAll("p")[3])

  // Unknown id or missing from DOM -> null.
  assert.equal(findArticleParagraphElement(body, paragraphs, "p99"), null)
  const truncatedBody = mountBody("<p>First paragraph.</p><p>Repeated line.</p>")
  assert.equal(findArticleParagraphElement(truncatedBody, paragraphs, "p5"), null)
})

test("loadStorySummarySnapshot caches resolved snapshots for synchronous reopen", async () => {
  const item = FIXTURE_CASES[0]
  const input = {
    entryId: item.entry_id,
    userId: item.user_id,
    title: item.title,
    contentHtml: item.content_html,
  }
  const loaded = await loadStorySummarySnapshot(input)
  assert.equal(loaded?.contentFingerprint, item.content_fingerprint)
  assert.deepEqual(peekCachedStorySummarySnapshot(input), loaded)
})

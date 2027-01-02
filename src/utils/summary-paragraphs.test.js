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

test("findArticleParagraphElement matches leaf p/li/blockquote candidates, checks counts, and handles Python whitespace", () => {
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

  // p3 came from <figcaption>, not a candidate in .article-body -> count mismatch (0 vs 1) -> null.
  assert.equal(findArticleParagraphElement(body, paragraphs, "p3"), null)

  // p4 has inline <a> before punctuation.
  assert.equal(findArticleParagraphElement(body, paragraphs, "p4"), body.querySelectorAll("p")[2])

  // p5 is the second "Repeated line." -> matches the 2nd <p> with that text.
  assert.equal(findArticleParagraphElement(body, paragraphs, "p5"), body.querySelectorAll("p")[3])

  // Unknown id or missing from DOM -> null.
  assert.equal(findArticleParagraphElement(body, paragraphs, "p99"), null)
  const truncatedBody = mountBody("<p>First paragraph.</p><p>Repeated line.</p>")
  assert.equal(findArticleParagraphElement(truncatedBody, paragraphs, "p5"), null)

  // List item + paragraphs with identical text: counts match across p/li/blockquote, p2 picks <p>Yes.</p>.
  const listHtml = "<ul><li>Yes.</li></ul><p>Yes.</p><p>Other words.</p><p>Yes.</p>"
  const listParagraphs = extractStoryParagraphs(listHtml)
  const listBody = mountBody(listHtml)
  assert.equal(
    findArticleParagraphElement(listBody, listParagraphs, "p1"),
    listBody.querySelector("li"),
  )
  assert.equal(
    findArticleParagraphElement(listBody, listParagraphs, "p2"),
    listBody.querySelector("p"),
  )
  assert.equal(
    findArticleParagraphElement(listBody, listParagraphs, "p4"),
    listBody.querySelectorAll("p")[2],
  )

  // Repeated sentence inside <aside>: 2 on screen vs 1 in service -> null (never jumps to aside).
  const asideHtml =
    "<p>Intro.</p><aside><p>We will not stop.</p></aside><p>Body.</p><p>We will not stop.</p>"
  const asideParagraphs = extractStoryParagraphs(asideHtml)
  const asideBody = mountBody(asideHtml)
  assert.equal(
    findArticleParagraphElement(asideBody, asideParagraphs, "p1"),
    asideBody.querySelector("p"),
  )
  assert.equal(findArticleParagraphElement(asideBody, asideParagraphs, "p3"), null)

  // Candidate containing another candidate is left out (nested blockquote and nested list).
  const nestedHtml =
    "<blockquote><p>Quoted.</p></blockquote>" +
    "<blockquote>Standalone quote.</blockquote>" +
    "<ul><li>Outer<ul><li>Inner</li></ul></li></ul>"
  const nestedParagraphs = extractStoryParagraphs(nestedHtml)
  const nestedBody = mountBody(nestedHtml)
  assert.equal(
    findArticleParagraphElement(nestedBody, nestedParagraphs, "p1"),
    nestedBody.querySelector("blockquote > p"),
  )
  assert.equal(
    findArticleParagraphElement(nestedBody, nestedParagraphs, "p2"),
    nestedBody.querySelectorAll("blockquote")[1],
  )
  assert.equal(findArticleParagraphElement(nestedBody, nestedParagraphs, "p3"), null)
  assert.equal(
    findArticleParagraphElement(nestedBody, nestedParagraphs, "p4"),
    nestedBody.querySelector("li li"),
  )

  // Page DOM text folding follows Python's whitespace set (U+0085/U+001C-U+001F folded, U+FEFF kept).
  const wsHtml =
    "<p>\u0085Leading\u001C\u001D\u001E\u001Fcontrols\u0085</p><p>\uFEFFBOM stays\uFEFF</p>"
  const wsParagraphs = extractStoryParagraphs(wsHtml)
  const wsBody = mountBody(wsHtml)
  assert.equal(findArticleParagraphElement(wsBody, wsParagraphs, "p1"), wsBody.querySelector("p"))
  assert.equal(
    findArticleParagraphElement(wsBody, wsParagraphs, "p2"),
    wsBody.querySelectorAll("p")[1],
  )
})

test("loadStorySummarySnapshot keeps only the last story snapshot", async () => {
  const first = FIXTURE_CASES[0]
  const second = FIXTURE_CASES[1]
  const firstInput = {
    entryId: first.entry_id,
    userId: first.user_id,
    title: first.title,
    contentHtml: first.content_html,
  }
  const secondInput = {
    entryId: second.entry_id,
    userId: second.user_id,
    title: second.title,
    contentHtml: second.content_html,
  }
  const loadedFirst = await loadStorySummarySnapshot(firstInput)
  assert.equal(loadedFirst?.contentFingerprint, first.content_fingerprint)
  assert.deepEqual(peekCachedStorySummarySnapshot(firstInput), loadedFirst)

  const loadedSecond = await loadStorySummarySnapshot(secondInput)
  assert.equal(loadedSecond?.contentFingerprint, second.content_fingerprint)
  assert.deepEqual(peekCachedStorySummarySnapshot(secondInput), loadedSecond)
  assert.equal(peekCachedStorySummarySnapshot(firstInput), undefined)
})

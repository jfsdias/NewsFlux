/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach } from "node:test"

import Polyglot from "node-polyglot"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

// The web build cannot write a summary on a phone, so who wrote one is checked here for all three.
const dom = await createDomHarness()
const { act, createElement, load, render } = dom
const { default: ArticleSummaryStates } = await load(
  "/src/components/Article/ArticleSummaryStates.jsx",
)
const { default: english } = await load("/src/locales/en-US.json")
const { default: portuguese } = await load("/src/locales/pt-BR.json")

afterEach(dom.cleanup)
after(dom.close)

const TEXT = "The harbour boats now leave an hour earlier."

const server = {
  status: "complete",
  modelLabel: "Model A",
  summary: {
    status: "complete",
    content_scope: "full",
    summary: TEXT,
    key_points: [],
    action_points: [],
    limitations: [],
    provenance: {},
  },
}

const ENGINES = {
  server,
  device: { status: "complete", deviceName: "Phone Model", deviceResult: TEXT },
  shortcut: {
    status: "complete",
    shortcutName: "Brief",
    shortcutResult: { summary: TEXT, truncated: false },
  },
}

const CREDITS = [
  [
    "en-US",
    english,
    {
      server: "Written by Model A, through your server",
      device:
        "Written on this phone by Phone Model. The article was not sent anywhere. It may contain errors.",
      shortcut: "Made by your Shortcut “Brief” on this iPhone.",
    },
  ],
  [
    "pt-BR",
    portuguese,
    {
      server: "Escrito por Model A, por meio do seu servidor",
      device:
        "Escrito neste telefone por Phone Model. O texto não foi enviado a lugar nenhum. Pode conter erros.",
      shortcut: "Feito pelo seu Atalho “Brief” neste iPhone.",
    },
  ],
]

const show = async (articleSummary, phrases = english, extraProps = {}) => {
  const polyglot = new Polyglot({ phrases })
  const { container } = await render(
    createElement(ArticleSummaryStates, { articleSummary, polyglot, ...extraProps }),
  )
  return container
}

for (const [language, phrases, credits] of CREDITS) {
  for (const [engine, articleSummary] of Object.entries(ENGINES)) {
    test(`a ${engine} summary starts with its text and is credited once at the end (${language})`, async () => {
      const container = await show(articleSummary, phrases)
      const result = container.querySelector(".article-intelligence-summary__result")

      assert.equal(result.firstElementChild.textContent, TEXT)
      // A count, not the node: a failing assertion would print the whole document.
      assert.equal(result.querySelectorAll("h2").length, 0)
      assert.equal(result.lastElementChild.textContent, credits[engine])
      assert.equal(container.textContent.split(credits[engine]).length, 2)
    })
  }
}

test("a writer without a name is not credited with a blank", async () => {
  const unnamed = await show({ ...server, modelLabel: undefined })
  assert.match(unnamed.textContent, /Written through your server$/u)
  await dom.cleanup()

  const phone = await show({ ...ENGINES.device, deviceName: "" })
  assert.match(phone.textContent, /Written on this phone\. The article was not sent anywhere\./u)
})

test("an empty section is left out with its heading; a filled one keeps it", async () => {
  const empty = await show(server)
  assert.equal(empty.querySelectorAll("h3").length, 0)
  await dom.cleanup()

  const filled = await show({
    ...server,
    summary: { ...server.summary, key_points: [{ text: "Two boats.", paragraph_ids: ["p1"] }] },
  })
  assert.equal(filled.querySelector("h3").textContent, "Key points")
  assert.equal(filled.querySelector("li").textContent, "Two boats.")
})

test("while writing, the reader is told where the article is being read", async () => {
  const phone = await show({ status: "loading", provenance: "device" })
  assert.equal(phone.textContent, "Writing on this phone…")
  await dom.cleanup()

  const away = await show({ status: "loading", provenance: "server" })
  assert.equal(away.textContent, "Asking your server…")
})

test("matching server fingerprint adds a jump button per found paragraph and hides links on mismatch", async () => {
  const { loadStorySummarySnapshot } = await load("/src/utils/summary-paragraphs.js")
  const html = "<p>First harbour paragraph.</p><p>Repeated line.</p><p>Repeated line.</p>"
  const entry = { id: 501, user_id: 1, title: "Harbour Shift", content: html }
  const snapshot = await loadStorySummarySnapshot({
    entryId: entry.id,
    userId: entry.user_id,
    title: entry.title,
    contentHtml: entry.content,
  })
  const body = document.createElement("div")
  body.className = "article-body"
  body.innerHTML = html
  document.body.append(body)

  const jumped = []
  const matchingSummary = {
    ...server,
    summary: {
      ...server.summary,
      schema_version: "2",
      profile: { sections: ["summary", "key_points"] },
      key_points: [
        { text: "Third paragraph point.", paragraph_ids: ["p3", "p1"] },
        { text: "Missing paragraph point.", paragraph_ids: ["p9"] },
      ],
      provenance: { content_fingerprint: snapshot.contentFingerprint },
    },
  }
  const container = await show(matchingSummary, english, {
    entry,
    userId: 1,
    getArticleBody: () => body,
    onJumpToParagraph: (target) => jumped.push(target),
  })
  await act(async () => {})

  const jumpButtons = container.querySelectorAll("button.article-intelligence-summary__jump")
  assert.equal(jumpButtons.length, 1)
  assert.equal(
    jumpButtons[0].getAttribute("aria-label"),
    "Go to this part of the story: Third paragraph point.",
  )
  jumpButtons[0].click()
  assert.equal(jumped.length, 1)
  assert.equal(jumped[0], body.querySelectorAll("p")[2])

  await dom.cleanup()
  document.body.append(body)
  const mismatched = await show(
    {
      ...matchingSummary,
      summary: {
        ...matchingSummary.summary,
        provenance: { content_fingerprint: "b".repeat(64) },
      },
    },
    english,
    {
      entry,
      userId: 1,
      getArticleBody: () => body,
      onJumpToParagraph: () => jumped.push("unexpected"),
    },
  )
  assert.equal(mismatched.querySelectorAll("button.article-intelligence-summary__jump").length, 0)
  assert.equal(jumped.length, 1)
})

test("tapping a jump button resolves the paragraph element again at tap time", async () => {
  const { loadStorySummarySnapshot } = await load("/src/utils/summary-paragraphs.js")
  const html = "<p>First harbour paragraph.</p><p>Target paragraph.</p>"
  const entry = { id: 502, user_id: 1, title: "Harbour Redraw", content: html }
  const snapshot = await loadStorySummarySnapshot({
    entryId: entry.id,
    userId: entry.user_id,
    title: entry.title,
    contentHtml: entry.content,
  })
  let body = document.createElement("div")
  body.className = "article-body"
  body.innerHTML = html
  document.body.append(body)

  const jumped = []
  const matchingSummary = {
    ...server,
    summary: {
      ...server.summary,
      schema_version: "2",
      profile: { sections: ["summary", "key_points"] },
      key_points: [{ text: "Second paragraph point.", paragraph_ids: ["p2"] }],
      provenance: { content_fingerprint: snapshot.contentFingerprint },
    },
  }
  const container = await show(matchingSummary, english, {
    entry,
    userId: 1,
    getArticleBody: () => body,
    onJumpToParagraph: (target) => jumped.push(target),
  })
  await act(async () => {})

  const jumpButton = container.querySelector("button.article-intelligence-summary__jump")
  assert.ok(jumpButton)

  // Redraw the body before the tap: the jump must hand over the live element, not the old one.
  const redrawnBody = document.createElement("div")
  redrawnBody.className = "article-body"
  redrawnBody.innerHTML = html
  body.replaceWith(redrawnBody)
  body = redrawnBody

  jumpButton.click()
  assert.equal(jumped.length, 1)
  assert.equal(jumped[0], redrawnBody.querySelectorAll("p")[1])
  assert.equal(jumped[0].isConnected, true)
})

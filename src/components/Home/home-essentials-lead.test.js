/* eslint-disable unicorn/filename-case -- sits beside the PascalCase component it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom

const { default: HomeEssentials } = await dom.load("/src/components/Home/HomeEssentials.jsx")
const { polyglotState } = await dom.load("/src/hooks/useLanguage.js")
const data = await dom.load("/src/store/dataState.js")
const { setHomeEssentialsEnabled } = await dom.load("/src/store/homeEssentialsState.js")

const feeds = [
  {
    id: 1,
    title: "Harbour Dispatch",
    site_url: "https://one.test/",
    category: { id: 1, title: "News" },
  },
  {
    id: 2,
    title: "Meadow Journal",
    site_url: "https://two.test/",
    category: { id: 1, title: "News" },
  },
]

const makeEntry = ({ id, feedId = 1, title, candidates = [], status = "unread" }) => ({
  id,
  title,
  url: `https://example.invalid/${id}`,
  published_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  status,
  starred: false,
  content: "",
  coverCardCandidates: candidates,
  feed_id: feedId,
  feed: feeds.find((feed) => feed.id === feedId),
})

const articleActivation = { getPrimaryLinkProps: (entry) => ({ href: `#/entry/${entry.id}` }) }

const mountEssentials = (entries) => {
  const items = entries.map((entry, index) => ({
    entry,
    number: index + 1,
    others: [],
    reason: null,
  }))
  return render(
    createElement(HomeEssentials, {
      articleActivation,
      entries,
      model: {
        categories: [],
        controls: {
          activeFeedId: "",
          canReset: false,
          canUndo: false,
          pick: () => {},
          picked: { categories: "", sources: "" },
          preferences: { categories: {}, sources: {} },
          reset: () => {},
          setFeedId: () => {},
          setPreference: () => {},
          undo: () => {},
        },
        grouping: true,
        groups: [],
        items,
        loaded: entries,
        now: Date.now(),
        sources: [],
      },
      personalizationNote: null,
      polyglot: polyglotState.get().polyglot,
    }),
  )
}

after(dom.close)
afterEach(dom.cleanup)
beforeEach(() => {
  setHomeEssentialsEnabled(true)
  data.commitCatalogData({ feedsData: feeds, categoriesData: [{ id: 1, title: "News" }] })
})

test("only Essential #1 with a large photo becomes a lead with one decorative image and one primary link", async () => {
  const large = [
    { kind: "figure-image", src: "https://example.invalid/lead.jpg", width: 1200, height: 800 },
  ]
  const { container } = await mountEssentials([
    makeEntry({ id: 1, feedId: 1, title: "Coastal ferry timetable returns", candidates: large }),
    makeEntry({ id: 2, feedId: 2, title: "Botanical archive opens", candidates: large }),
  ])

  const items = [...container.querySelectorAll("li.home-essentials-item")]
  assert.equal(items.length, 2)
  assert.ok(items[0].classList.contains("home-essentials-lead"))
  assert.ok(!items[1].classList.contains("home-essentials-lead"))

  const img = items[0].querySelector("img.home-essentials-lead-photo")
  assert.ok(img)
  assert.equal(img.getAttribute("alt"), "")
  assert.equal(items[0].querySelectorAll("a[href]").length, 1)
  assert.equal(items[1].querySelector("img.home-essentials-lead-photo"), null)
})

test("no photo or a small photo keeps Essential #1 as today's compact row with no empty frame", async () => {
  const small = [
    { kind: "content-image", src: "https://example.invalid/small.jpg", width: 150, height: 100 },
  ]
  for (const candidates of [[], small]) {
    const { container } = await mountEssentials([
      makeEntry({ id: 10, title: "Quiet winter schedule", candidates }),
    ])
    assert.equal(container.querySelectorAll(".home-essentials-lead").length, 0)
    assert.equal(container.querySelectorAll(".home-essentials-lead-media").length, 0)
    await dom.cleanup()
  }
})

test("a lead photo that fails to load falls back to the compact row with no empty frame", async () => {
  const large = [
    { kind: "figure-image", src: "https://example.invalid/broken.jpg", width: 1200, height: 800 },
  ]
  const { container } = await mountEssentials([
    makeEntry({ id: 20, title: "Storm breakwater report", candidates: large }),
  ])

  const img = container.querySelector("img.home-essentials-lead-photo")
  assert.ok(img)
  await act(async () => {
    img.dispatchEvent(new dom.window.Event("error"))
  })

  assert.equal(container.querySelectorAll(".home-essentials-lead").length, 0)
  assert.equal(container.querySelectorAll(".home-essentials-lead-media").length, 0)
  assert.equal(
    container.querySelector("li.home-essentials-item a.home-essentials-title")?.textContent,
    "Storm breakwater report",
  )
})

const settle = async (img, type, size) => {
  if (size) {
    for (const [key, value] of Object.entries(size)) {
      Object.defineProperty(img, key, { configurable: true, value })
    }
  }
  await act(async () => {
    img.dispatchEvent(new dom.window.Event(type))
  })
}

const photo = (name, width, height) => ({
  kind: "figure-image",
  src: `https://example.invalid/${name}.jpg`,
  width,
  height,
})

test("a failed lead photo is followed by another large one, never by a thumbnail", async () => {
  const { container } = await mountEssentials([
    makeEntry({
      id: 30,
      title: "Lighthouse road reopens",
      candidates: [photo("first", 1200, 800), photo("thumb", 150, 100), photo("second", 900, 600)],
    }),
  ])

  await settle(container.querySelector("img.home-essentials-lead-photo"), "error")
  const next = container.querySelector("img.home-essentials-lead-photo")
  assert.equal(next.getAttribute("src"), "https://example.invalid/second.jpg")

  await settle(next, "error")
  assert.equal(container.querySelectorAll(".home-essentials-lead").length, 0)
})

test("a loaded photo leads only when its file is large and not a strip, whatever its feed says", async () => {
  for (const [naturalWidth, naturalHeight, leads, declared] of [
    [1200, 800, 1],
    [600, 1000, 1],
    [480, 320, 0],
    [120, 90, 0],
    [900, 100, 0],
    [0, 0, 0],
    [1200, 800, 1, { height: 800, width: 1200 }],
    [120, 80, 0, { height: 800, width: 1200 }],
  ]) {
    const { container } = await mountEssentials([
      makeEntry({
        id: 40,
        title: "Orchard census begins",
        candidates: [
          { kind: "content-image", src: "https://example.invalid/loaded.jpg", ...declared },
        ],
      }),
    ])
    const img = container.querySelector("img.home-essentials-lead-photo")
    assert.ok(img)
    await settle(img, "load", { naturalHeight, naturalWidth })
    assert.equal(container.querySelectorAll(".home-essentials-lead").length, leads)
    await dom.cleanup()
  }
})

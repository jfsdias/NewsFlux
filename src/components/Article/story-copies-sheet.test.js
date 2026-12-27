/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom

const [{ useState }, { useStore }, { MemoryRouter }] = await Promise.all([
  import("react"),
  import("@nanostores/react"),
  import("react-router"),
])

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const { default: AppDataContext } = await dom.load("/src/contexts/app-data-context.js")
const { default: ArticleEntry } = await dom.load("/src/components/Article/ArticleEntry.jsx")
const { useStoryCopies } = await dom.load("/src/components/Article/StoryCopies.jsx")
const { default: useArticleCardActivation } = await dom.load(
  "/src/hooks/useArticleCardActivation.js",
)
const { authState, resetAuth } = await dom.load("/src/store/authState.js")
const { resetContent, setArticleListSource, setEntries } = await dom.load(
  "/src/store/contentState.js",
)
const { resetData, setFeedsData } = await dom.load("/src/store/dataState.js")
const { feedTriageResultState } = await dom.load("/src/store/feedTriageState.js")
const { sameStoryState } = await dom.load("/src/store/sameStoryState.js")
const { updateSettings } = await dom.load("/src/store/settingsState.js")
const { storyCopiesState } = await dom.load("/src/store/storyCopiesState.js")

const FEEDS = [
  {
    id: 1,
    title: "Morning Lantern",
    site_url: "https://lantern.example.invalid",
    feed_url: "https://lantern.example.invalid/rss",
    category: { id: 1, title: "Cities" },
  },
  {
    id: 2,
    title: "Harbour Notes",
    site_url: "https://harbour.example.invalid",
    feed_url: "https://harbour.example.invalid/rss",
    category: { id: 1, title: "Cities" },
  },
  {
    id: 3,
    title: "Field Lens",
    site_url: "https://field.example.invalid",
    feed_url: "https://field.example.invalid/rss",
    category: { id: 1, title: "Cities" },
  },
]

const NOW_ISO = new Date("2026-12-26T12:00:00.000Z").toISOString()

const makeEntry = (id, feedId, title) => ({
  id,
  feed_id: feedId,
  feed: FEEDS.find((f) => f.id === feedId),
  status: "unread",
  starred: false,
  title,
  url: `https://example.invalid/${id}`,
  content: "<p>Body</p>",
  published_at: NOW_ISO,
  reading_time: 3,
})

const deferred = () => {
  let resolveDeferred
  const promise = new Promise((resolve) => {
    resolveDeferred = resolve
  })
  return { promise, resolve: resolveDeferred }
}

const noop = () => {}

const originalFetch = globalThis.fetch

after(async () => {
  globalThis.fetch = originalFetch
  await dom.close()
})

afterEach(async () => {
  globalThis.fetch = originalFetch
  await dom.cleanup()
})

beforeEach(() => {
  resetContent()
  resetData()
  resetAuth()
  sameStoryState.set(new Map())
  setFeedsData(FEEDS)
  updateSettings({ removeDuplicates: "none", feedTriage: false, openSourceOnCardClick: false })
  setArticleListSource({ from: "feed", id: 1 })
})

test("memoized ArticleEntry cards re-render only the card whose same-story copies change", async () => {
  const entries = [
    makeEntry(101, 1, "Waterfront library opens to residents"),
    makeEntry(102, 1, "Harbour ferry adds late evening crossing"),
    makeEntry(103, 1, "Community garden opens near train station"),
  ]
  setEntries(entries)
  feedTriageResultState.set({ scope: "test", largeView: false, groups: [] })
  sameStoryState.set(
    new Map([
      [
        101,
        {
          title: entries[0].title,
          near: 0,
          others: [
            {
              id: 201,
              feed_id: 2,
              published_at: NOW_ISO,
              title: entries[0].title,
              score: 7,
              cosine: 0.9,
              near: 0,
              rivals: [],
            },
          ],
        },
      ],
    ]),
  )

  const renderCounts = new Map([
    [101, 0],
    [102, 0],
    [103, 0],
  ])
  const SpyPresenter = ({ displayTitle, entry }) => {
    renderCounts.set(entry.id, (renderCounts.get(entry.id) ?? 0) + 1)
    return createElement(
      "div",
      { className: "list-entry-content" },
      createElement("span", { className: "list-entry-meta" }, displayTitle),
    )
  }
  const articleActivation = {
    getPrimaryLinkProps: (item) => ({ href: `#/entry/${item.id}`, onClick: () => {} }),
    openInReactFlux: () => {},
    opensSourceOnCardClick: false,
  }

  const APP_DATA = { fetchAppData: async () => {}, refreshFeedData: async () => {} }
  const ListHarness = () => {
    const storyCopies = useStore(storyCopiesState)
    return createElement(
      "div",
      null,
      entries.map((entry) =>
        createElement(ArticleEntry, {
          key: entry.id,
          articleActivation,
          bulkSelected: false,
          copies: storyCopies.get(entry.id),
          entry,
          layout: "list",
          observeRead: noop,
          presenter: SpyPresenter,
          selectionDisabled: false,
          selectionMode: false,
          onSelectionCheckboxFocus: noop,
          onToggleSelection: noop,
        }),
      ),
    )
  }

  await render(
    createElement(
      AppDataContext.Provider,
      { value: APP_DATA },
      createElement(MemoryRouter, null, createElement(ListHarness)),
    ),
  )
  assert.deepEqual(
    [...renderCounts.entries()],
    [
      [101, 1],
      [102, 1],
      [103, 1],
    ],
  )

  // New answer updates ONLY story 102; cards 101 and 103 must NOT re-render.
  await act(async () => {
    sameStoryState.set(
      new Map([
        [101, sameStoryState.get().get(101)],
        [
          102,
          {
            title: entries[1].title,
            near: 0,
            others: [
              {
                id: 202,
                feed_id: 3,
                published_at: NOW_ISO,
                title: entries[1].title,
                score: 8,
                cosine: 0.91,
                near: 0,
                rivals: [],
              },
            ],
          },
        ],
      ]),
    )
  })

  assert.deepEqual(
    [...renderCounts.entries()],
    [
      [101, 1],
      [102, 2],
      [103, 1],
    ],
  )
})

const lines = () => [...document.querySelectorAll(".story-copy")]
const line = (id) => lines().find(({ dataset }) => dataset.copyId === String(id)) ?? null

const entry = makeEntry(101, 1, "Waterfront library opens")
const unloaded = (id, feedId = 2, title = entry.title) => ({
  id,
  feed_id: feedId,
  published_at: NOW_ISO,
  title,
})

/** A card's button and sheet, with every request for an entry waiting for its answer. */
const openSheet = async (copies) => {
  authState.set({ server: "https://miniflux.example.invalid", token: "tok-1" })
  const requests = new Map()
  globalThis.fetch = async (url, init = {}) => {
    const id = Number(String(url).split("/").pop())
    const gate = deferred()
    requests.set(id, { ...gate, signal: init.signal })
    return gate.promise
  }
  const opened = []
  let setCopies
  const Card = () => {
    const [shown, setShown] = useState(copies)
    setCopies = setShown
    const articleActivation = useArticleCardActivation((item) => opened.push(item))
    const { button, sheet } = useStoryCopies({
      articleActivation,
      copies: shown,
      displayTitle: entry.title,
      entry,
      hasMenu: true,
    })
    return createElement("div", null, button, sheet)
  }
  const { container } = await render(createElement(MemoryRouter, null, createElement(Card)))
  await act(async () => container.querySelector(".story-copies-button").click())
  const answer = (id, body, status = 200) =>
    act(async () => requests.get(id).resolve(Response.json(body, { status })))
  return { answer, opened, requests, show: (next) => act(async () => setCopies(next)) }
}

test("the sheet shows every line at once, then what is unread; a story that is gone leaves", async () => {
  const { answer, requests } = await openSheet([
    unloaded(201),
    unloaded(202, 3, "Another headline"),
    unloaded(203),
  ])
  assert.equal(lines().length, 3)
  assert.equal(document.querySelectorAll(".story-copy-dot").length, 0)
  assert.deepEqual([...requests.keys()].toSorted(), [201, 202, 203])

  await answer(201, makeEntry(201, 2, entry.title))
  await answer(202, { error_message: "Not found" }, 404)
  await answer(203, { error_message: "Boom" }, 500)
  assert.equal(line(202), null)
  assert.ok(line(201).querySelector(".story-copy-dot"))
  assert.equal(line(203).querySelector(".story-copy-dot"), null)
})

test("the sheet asks for twenty at most, says so when nothing is left, and closing drops the rest", async () => {
  const many = await openSheet(Array.from({ length: 23 }, (_, index) => unloaded(300 + index)))
  assert.equal(many.requests.size, 20)
  assert.equal(lines().length, 23)
  await act(async () => document.querySelector(".reader-action-sheet [aria-label='Close']").click())
  assert.ok([...many.requests.values()].every(({ signal }) => signal.aborted))

  const { answer } = await openSheet([unloaded(205)])
  await answer(205, { error_message: "Not found" }, 404)
  assert.equal(document.querySelector(".story-copy-empty")?.textContent, "No stories")
})

test("a copy the index learns of while the sheet is open is the only one asked for", async () => {
  const { answer, requests, show } = await openSheet([unloaded(201), unloaded(202, 3)])
  await answer(202, { error_message: "Not found" }, 404)
  const [first, second] = [requests.get(201), requests.get(202)]
  await show([unloaded(201), unloaded(202, 3), unloaded(203)])
  assert.equal(requests.get(201), first)
  assert.equal(requests.get(202), second)
  assert.equal(first.signal.aborted, false)
  assert.ok(requests.has(203))
  await answer(201, makeEntry(201, 2, entry.title))
  assert.ok(line(201).querySelector(".story-copy-dot"))
  assert.equal(line(202), null)
})

const press = (element, type, init = {}) =>
  act(async () => {
    element.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, ...init }),
    )
  })

test("a copy opens however it is tapped, loaded or not, and its link is never called invalid", async () => {
  updateSettings({ openSourceOnCardClick: true })
  const early = await openSheet([unloaded(201)])
  assert.equal(line(201).getAttribute("href"), "/entry/201")
  await press(line(201), "auxclick", { button: 1 })
  assert.equal(document.querySelector(".arco-message"), null)
  await press(line(201), "click")
  assert.equal(document.querySelector(".arco-message"), null)
  await early.answer(201, makeEntry(201, 2, entry.title))
  assert.deepEqual(
    early.opened.map(({ id }) => id),
    [201],
  )
  await dom.cleanup()

  const newTab = await openSheet([unloaded(202)])
  await press(line(202), "click", { metaKey: true })
  assert.equal(document.querySelector(".arco-message"), null)
  assert.deepEqual(newTab.opened, [])
  await dom.cleanup()

  const late = await openSheet([unloaded(203)])
  await late.answer(203, makeEntry(203, 2, entry.title))
  assert.equal(line(203).getAttribute("href"), "https://example.invalid/203")
  await dom.cleanup()

  updateSettings({ openSourceOnCardClick: false })
  const inApp = await openSheet([unloaded(204)])
  await inApp.answer(204, makeEntry(204, 2, entry.title))
  await press(line(204), "click")
  assert.deepEqual(
    inApp.opened.map(({ id }) => id),
    [204],
  )
})

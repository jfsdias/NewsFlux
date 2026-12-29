import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach, mock } from "node:test"

import dayjs from "dayjs"
import Polyglot from "node-polyglot"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, load, render } = dom
const { polyglotState } = await load("/src/hooks/useLanguage.js")
const { default: TimeLabel } = await load("/src/components/ui/TimeLabel.jsx")
const { default: ArticleListItem } = await load("/src/components/Article/ArticleListItem.jsx")
const { default: ArticleEnd } = await load("/src/components/Article/ArticleEnd.jsx")
const { default: ReaderCommandsContext } = await load("/src/contexts/reader-commands-context.js")
const { UpdatedLabel } = await load("/src/components/Article/ListHeaderControls.jsx")
const { updateSettings } = await load("/src/store/settingsState.js")
const { default: useDateLabels } = await load("/src/hooks/useDateLabels.js")
const { formatDayTime } = await load("/src/utils/date.js")
const { currentDayState } = await load("/src/store/clockState.js")
const { default: phrases } = await load("/src/locales/pt-BR.json")
const english = polyglotState.get()

const MINUTE = 60_000
const START = new Date(2026, 5, 10, 21, 0).getTime()
const ago = (minutes) => new Date(START - minutes * MINUTE).toISOString()
let hidden = false
Object.defineProperty(document, "visibilityState", {
  configurable: true,
  get: () => (hidden ? "hidden" : "visible"),
})
const pass = (minutes) => act(async () => mock.timers.tick(minutes * MINUTE))
/** The page is left and shown again: no timer ran meanwhile, as on a phone. */
const returnAfter = (minutes) =>
  act(async () => {
    mock.timers.setTime(Date.now() + minutes * MINUTE)
    document.dispatchEvent(new Event("visibilitychange"))
  })

beforeEach(() => mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: START }))
afterEach(async () => {
  await dom.cleanup()
  // A store outlives its last reader by a second, and then so does the clock it was reading: wait
  // for both, or the next test inherits a clock that has stopped.
  mock.timers.tick(1000)
  mock.timers.tick(1000)
  mock.timers.reset()
  hidden = false
  polyglotState.set(english)
})
after(dom.close)

const row = (entry) =>
  createElement(ArticleListItem, {
    displayTitle: "Harbour bridge closes for repairs",
    entry: { id: 1, published_at: ago(37), reading_time: 4, starred: false, ...entry },
    feed: { id: 1, title: "Outlet" },
    previewContent: "",
    sourceDescriptionId: "source-1",
    sourceName: "Outlet",
  })

test("a time label follows the clock while it is on screen", async () => {
  const { container } = await render(createElement(TimeLabel, { compact: true, value: ago(3) }))
  assert.equal(container.textContent, "3 min")
  await pass(2)
  assert.equal(container.textContent, "5 min")
})

test("a list left open for hours tells the right age when it is shown again", async () => {
  const { container } = await render(row())
  const time = container.querySelector("time")
  assert.equal(time.textContent, "37 minutes ago")
  await returnAfter(5 * 60)
  assert.equal(time.textContent, "6 hours ago")
})

test("the list header does not say 'just now' for ever", async () => {
  const { container } = await render(
    createElement(UpdatedLabel, { polyglot: english.polyglot, updatedAt: START }),
  )
  assert.equal(container.textContent, "Updated just now")
  await pass(2)
  assert.equal(container.textContent, "Updated 2 minutes ago")
})

test("the phone header has a short time, in three lengths", async () => {
  const { container } = await render(
    createElement(UpdatedLabel, { compact: true, polyglot: english.polyglot, updatedAt: START }),
  )
  const texts = () => [...container.querySelectorAll("span > span")].map((el) => el.textContent)
  assert.deepEqual(texts(), ["Updated just now", "just now", "now"])
  await pass(44)
  assert.deepEqual(texts(), ["Updated 44 min ago", "44 min ago", "44 min"])
})

test("the next and previous stories at the end of an article tell their age", async () => {
  const neighbor = { id: 2, title: "Ferry times", feed: { title: "Outlet" }, published_at: ago(37) }
  const commands = { canNavigateNext: true, canNavigatePrevious: false, nextEntry: neighbor }
  const { container } = await render(
    createElement(ReaderCommandsContext.Provider, { value: commands }, createElement(ArticleEnd)),
  )
  const meta = container.querySelector(".article-end__meta")
  assert.equal(meta.textContent, "Outlet · 37 minutes ago")
  await returnAfter(60)
  assert.equal(meta.textContent, "Outlet · 2 hours ago")
})

test("a hidden page does not draw its times again until it is shown", async () => {
  const { container } = await render(createElement(TimeLabel, { compact: true, value: ago(3) }))
  hidden = true
  await pass(10)
  assert.equal(container.textContent, "3 min")
  hidden = false
  await returnAfter(0)
  assert.equal(container.textContent, "13 min")
})

test("a frozen reference time stays frozen", async () => {
  const { container } = await render(createElement(TimeLabel, { asOf: START, value: ago(60) }))
  assert.equal(container.textContent, "an hour ago")
  await returnAfter(5 * 60)
  assert.equal(container.textContent, "an hour ago")
})

test("a new language reaches the times and the reading time of a row already drawn", async () => {
  updateSettings({ showEstimatedReadingTime: true })
  const { container } = await render(row())
  assert.match(container.textContent, /4 minutes/)
  dayjs.locale("pt-br")
  await act(async () =>
    polyglotState.set({ polyglot: new Polyglot({ locale: "pt-BR", phrases }), language: "pt-BR" }),
  )
  dayjs.locale("en")
  assert.match(container.textContent, /4 minutos/)
})

test("a time of another day says which day, in the current language", async () => {
  const Fetched = () => {
    const { formatDayTime } = useDateLabels()
    return formatDayTime(ago(0), new Date(2026, 5, 11).getTime())
  }
  const { container } = await render(createElement(Fetched))
  assert.equal(container.textContent, "Wed 9:00 PM")
  dayjs.locale("pt-br")
  await act(async () => polyglotState.set({ ...english }))
  dayjs.locale("en")
  assert.equal(container.textContent, "qua 21:00")
  assert.equal(formatDayTime(ago(0), START), "9:00 PM")
})

test("the current day changes at midnight, not at every tick", async () => {
  const days = []
  const stop = currentDayState.subscribe((day) => days.push(new Date(day).getDate()))
  mock.timers.tick(170 * MINUTE)
  assert.deepEqual(days, [10])
  mock.timers.tick(20 * MINUTE)
  assert.deepEqual(days, [10, 11])
  stop()
})

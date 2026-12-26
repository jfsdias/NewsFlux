import { readFile } from "node:fs/promises"

import { expect, test } from "./support/fixtures.js"

/*
 * HIGHLIGHT: highlights and notes (NF-0805, docs/HIGHLIGHTS_STORAGE.md). Story 501 of the invented
 * "morning" dataset. A passage is selected through a DOM Range, as a long press would leave it, and
 * the buttons are tapped. Everything is kept in localStorage["highlights-v1"] and drawn with the CSS
 * Custom Highlight API, so both are read from the page.
 *
 * MAGAZINE-SPREAD-STORY: a story opened from the open-book Catch up shows above the spread.
 */

const PHONE = { width: 420, height: 912 }
const VIEWPORTS = [
  { id: "416", width: 416, height: 657 },
  { id: "466", width: 466, height: 678 },
  { id: "616", width: 616, height: 816 },
  { id: "951", width: 951, height: 669 },
]
// The synthetic fold is the iPhone Duo's alone: an iPhone user agent on the Duo's screen.
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1"
const BOOK = { width: 951, height: 669, touch: true, userAgent: IPHONE_UA }
const FOLD = BOOK.width / 2
const MIN_TARGET = 44
const SETTINGS = { markReadBy: "manually" }
const TITLE = "Canal boats carry the early shift across the old harbour"
const ACCOUNT = "1:audit"
// WebKit alone reports this on every load of the app; the observers settle on the next frame.
const WEBKIT_RESIZE_OBSERVER_LOOP = "ResizeObserver loop completed with undelivered notifications."

const bar = (page) => page.getByRole("toolbar", { name: "Selected passage" })
const sheet = (page) => page.getByRole("dialog", { name: "Highlight", exact: true })
const highlightsPage = (page) => page.getByTestId("highlights-page")

const open = async (openApp, mock, { path = "/catch-up/entry/501", ...options } = {}) => {
  await mock.dataset("morning")
  return openApp({ path, touch: true, settings: SETTINGS, ...PHONE, ...options })
}

const expectStory = async (page) => {
  await expect(page.locator(".article-title")).toContainText(TITLE)
  await expect(page.locator(".article-body p").first()).toBeVisible()
}

// Selects `length` characters of a paragraph, from `start`, and answers with the selected words.
const select = (page, { paragraph, start, length }) =>
  page.evaluate(
    ([index, from, size]) => {
      const node = document.querySelectorAll(".article-body p")[index]
      node.scrollIntoView({ block: "center" })
      const text = [...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE)
      const range = document.createRange()
      range.setStart(text, from)
      range.setEnd(text, from + size)
      const selection = document.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      return range.toString().trim()
    },
    [paragraph, start, length],
  )

const FIRST = { paragraph: 0, start: 4, length: 60 }
const SECOND = { paragraph: 1, start: 30, length: 90 }

const stored = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("highlights-v1") ?? "null")?.highlights ?? [])

const drawn = (page) =>
  page.evaluate(() => ({
    plain: CSS.highlights.get("nf-highlight")?.size ?? 0,
    noted: CSS.highlights.get("nf-highlight-note")?.size ?? 0,
  }))

const highlight = async (page, passage) => {
  const quote = await select(page, passage)
  await bar(page).getByRole("button", { name: "Highlight", exact: true }).tap()
  await expect(bar(page)).toBeHidden()
  return quote
}

const annotate = async (page, passage, note) => {
  const quote = await select(page, passage)
  await bar(page).getByRole("button", { name: "Note", exact: true }).tap()
  await sheet(page).getByRole("textbox", { name: "Note" }).fill(note)
  await sheet(page).getByRole("button", { name: "Done" }).tap()
  await expect(sheet(page)).toBeHidden()
  return quote
}

// The middle of the first line of a drawn mark, once the mark is in sight.
const markPoint = (page, layer) =>
  page.evaluate((name) => {
    const [range] = CSS.highlights.get(name)
    range.startContainer.parentElement.scrollIntoView({ block: "center" })
    const [rect] = range.getClientRects()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }, layer)

// Where the first mark starts, as a share of the window's height; -1 with no mark.
const markTopShare = (page) =>
  page.evaluate(() => {
    const [range] = CSS.highlights.get("nf-highlight") ?? []
    return range ? range.getBoundingClientRect().top / innerHeight : -1
  })

const record = (overrides) => ({
  id: "seed-1",
  account: ACCOUNT,
  entryId: 501,
  url: "https://feed21.example.invalid/story/501",
  title: TITLE,
  source: "Morning Lantern",
  publishedAt: "2026-01-02T06:00:00Z",
  quote: "morning crew arrives before the light",
  prefix: "The ",
  suffix: " does, and the work",
  position: 4,
  note: "",
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  ...overrides,
})

// Puts a list on the device before the app reads it, then loads the page again.
const seed = async ({ context, page }, highlights) => {
  await context.addInitScript((value) => {
    if (localStorage.getItem("highlights-v1") === null) {
      localStorage.setItem("highlights-v1", JSON.stringify({ version: 1, highlights: value }))
    }
  }, highlights)
  await page.reload()
}

// What is cut by the window or too small to tap: `locator` itself and the buttons in it.
const misplaced = (locator) =>
  locator.evaluate((root, minimum) => {
    const problems = []
    for (const node of [root, ...root.querySelectorAll("button, [role='button']")]) {
      const { top, right, bottom, left, width, height } = node.getBoundingClientRect()
      if (width === 0 && height === 0) {
        continue
      }
      const isOutside =
        left < -0.5 || top < -0.5 || right > innerWidth + 0.5 || bottom > innerHeight + 0.5
      const isSmall = node !== root && (width < minimum - 0.5 || height < minimum - 0.5)
      if (isOutside || isSmall) {
        const name = node === root ? "the box" : node.textContent.trim() || node.ariaLabel
        problems.push(`${name} ${Math.round(width)}x${Math.round(height)} at ${left},${top}`)
      }
    }
    return problems
  }, MIN_TARGET)

const leftEdge = (locator) => locator.evaluate((node) => node.getBoundingClientRect().left)

// The sheet slides in: wait for where it comes to rest.
const expectRightPage = async (locator) => {
  await expect(locator).toBeVisible()
  await expect.poll(() => leftEdge(locator)).toBeGreaterThanOrEqual(FOLD)
}

test("HIGHLIGHT-1: a selected passage is highlighted on the device, and nothing is sent", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock)
  await expectStory(page)
  const me = await mock.json("/v1/me")
  const mutations = await mock.mutations()
  const sent = []
  page.on("request", (request) => {
    if (request.method() !== "GET") {
      sent.push(`${request.method()} ${request.url()}`)
    }
  })

  const quote = await select(page, FIRST)
  await expect(bar(page)).toBeVisible()
  await expect(bar(page).getByRole("button", { name: "Highlight", exact: true })).toBeVisible()
  await expect(bar(page).getByRole("button", { name: "Note", exact: true })).toBeVisible()
  await bar(page).getByRole("button", { name: "Highlight", exact: true }).tap()

  await expect(bar(page)).toBeHidden()
  await expect.poll(() => drawn(page)).toEqual({ plain: 1, noted: 0 })
  const list = await stored(page)
  expect(list).toHaveLength(1)
  expect(list[0]).toMatchObject({
    account: `${me.id}:${me.username}`,
    entryId: 501,
    title: TITLE,
    quote,
    note: "",
  })
  expect(list[0].id).toBeTruthy()
  expect(sent).toEqual([])
  expect(await mock.mutations()).toEqual(mutations)
  expect(errors).toEqual([])
})

test("HIGHLIGHT-2: a note is written in the sheet and both marks come back after a reload", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock)
  await expectStory(page)
  await highlight(page, FIRST)

  await select(page, SECOND)
  await bar(page).getByRole("button", { name: "Note", exact: true }).tap()
  const note = sheet(page).getByRole("textbox", { name: "Note" })
  await expect(note).toBeFocused()
  await note.fill("Check the timetable before the weekend.")
  await sheet(page).getByRole("button", { name: "Done" }).tap()
  await expect(sheet(page)).toBeHidden()

  const notes = async () => {
    const list = await stored(page)
    return list.map((item) => item.note)
  }
  await expect.poll(notes).toEqual(["", "Check the timetable before the weekend."])
  await expect.poll(() => drawn(page)).toEqual({ plain: 1, noted: 1 })

  await page.reload()
  await expectStory(page)
  await expect.poll(() => drawn(page)).toEqual({ plain: 1, noted: 1 })
  expect(await notes()).toEqual(["", "Check the timetable before the weekend."])
  expect(errors).toEqual([])
})

test("HIGHLIGHT-3: a tap on a mark opens it, and a deleted highlight comes back with Undo", async ({
  mock,
  openApp,
}) => {
  const closed = { width: 475, height: 751 }
  const { page, errors } = await open(openApp, mock, closed)
  await expectStory(page)
  const quote = await annotate(page, FIRST, "Ask at the harbour office.")
  await expect.poll(() => drawn(page)).toEqual({ plain: 0, noted: 1 })

  const point = await markPoint(page, "nf-highlight-note")
  await page.touchscreen.tap(point.x, point.y)
  await expect(sheet(page).locator("blockquote")).toHaveText(quote)
  // Android ends the window above the keyboard. The note stays focused and the bar stays horizontal.
  const note = sheet(page).getByRole("textbox", { name: "Note" })
  const readerBar = page.getByTestId("reader-rail")
  await note.focus()
  await page.setViewportSize({ width: closed.width, height: 418 })
  await expect(note).toBeFocused()
  await expect(page.locator(".app")).toHaveAttribute("data-window-class", "COMPACT")
  await expect(readerBar).toHaveCSS("flex-direction", "row")
  await sheet(page).getByRole("button", { name: "Delete" }).tap()

  await expect(sheet(page)).toBeHidden()
  await expect.poll(() => stored(page)).toEqual([])
  await expect.poll(() => drawn(page)).toEqual({ plain: 0, noted: 0 })
  await expect(page.getByText("Highlight and note deleted")).toBeVisible()
  await expect(readerBar).toHaveCSS("flex-direction", "row")
  // Selecting a passage can scroll the controls away. Bring them back before comparing the edges.
  await readerBar.locator("button").first().focus()
  await expect(readerBar).toHaveCSS("opacity", "1")
  const notice = page.locator(".nf-snackbar")
  await expect(page.locator(".arco-notification-wrapper").filter({ has: notice })).toHaveCSS(
    "bottom",
    "80px",
  )
  const [message, controls] = await Promise.all([notice.boundingBox(), readerBar.boundingBox()])
  expect(controls.y + controls.height).toBeLessThanOrEqual(418)
  expect(message.y + message.height).toBeLessThanOrEqual(controls.y)
  await page.getByRole("button", { name: "Undo" }).tap()
  await page.setViewportSize(closed)

  await expect.poll(() => drawn(page)).toEqual({ plain: 0, noted: 1 })
  expect(await stored(page)).toMatchObject([{ quote, note: "Ask at the harbour office." }])
  expect(errors).toEqual([])
})

test("HIGHLIGHT-4: More actions counts the story's highlights and leads to them", async ({
  mock,
  openApp,
}) => {
  // A short window, so the second passage can be out of sight.
  const { page, errors } = await open(openApp, mock, { height: 560 })
  await expectStory(page)
  const more = page.getByRole("button", { name: "More actions", exact: true })
  const count = page.getByText(/^\d+ highlights?$/)

  await more.tap()
  await expect(page.getByText("Mute source")).toBeVisible()
  await expect(count).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(page.getByText("Mute source")).toBeHidden()

  await highlight(page, FIRST)
  const last = await highlight(page, SECOND)
  await expect.poll(() => drawn(page)).toEqual({ plain: 2, noted: 0 })
  const passage = () =>
    page.evaluate(() => {
      const ranges = [...CSS.highlights.get("nf-highlight")]
      const range = ranges.at(-1)
      const { top, bottom } = range.getBoundingClientRect()
      return top >= 0 && bottom <= innerHeight
    })
  // Back to the top of the story: the second passage is below the window.
  await page.locator(".article-title").evaluate((node) => node.scrollIntoView({ block: "end" }))
  await expect.poll(passage).toBe(false)

  await more.tap()
  await page.getByText("2 highlights", { exact: true }).tap()
  const list = page.getByRole("dialog", { name: "Highlights & Notes" })
  await list.getByRole("button", { name: last }).tap()
  await expect(list).toBeHidden()
  await expect.poll(passage).toBe(true)

  await more.tap()
  await page.getByText("2 highlights", { exact: true }).tap()
  await list.getByRole("button", { name: "See all highlights" }).tap()
  await expect(page).toHaveURL(/\/highlights$/)
  await expect(highlightsPage(page)).toBeVisible()
  expect(errors).toEqual([])
})

test("HIGHLIGHT-5: the highlights page groups by story, shows a passage in it and returns", async ({
  mock,
  openApp,
}) => {
  // A short window: the second paragraph starts below it.
  const { page, errors } = await open(openApp, mock, { path: "/highlights", height: 560 })
  await expect(page.getByRole("heading", { name: "No highlights yet" })).toBeVisible()
  await page.goto("/sources")
  await expect(page.locator(".sources-category").first()).toBeVisible()
  await expect(page.getByTestId("sources-highlights")).toHaveCount(0)

  await page.goto("/catch-up/entry/501")
  await expectStory(page)
  const quote = await highlight(page, SECOND)

  await page.goto("/sources")
  await expect(page.getByTestId("sources-highlights")).toBeVisible()
  await page.getByTestId("sources-highlights").tap()
  await expect(page).toHaveURL(/\/highlights$/)
  const story = highlightsPage(page).locator("section", {
    has: page.getByRole("heading", { name: TITLE }),
  })
  await expect(story.getByRole("button", { name: quote })).toBeVisible()

  await story.getByRole("button", { name: quote }).tap()
  await sheet(page).getByRole("button", { name: "Show in story" }).tap()
  await expect(page).toHaveURL(/\/entry\/501$/)
  await expectStory(page)
  // The story is brought to the passage, a third of the way down, not left at its top.
  await expect.poll(() => markTopShare(page)).toBeGreaterThan(0.15)
  await expect.poll(() => markTopShare(page)).toBeLessThan(0.5)
  // Asked for once: the entry in the history no longer names the passage.
  await expect.poll(() => page.evaluate(() => history.state?.usr?.highlightId ?? null)).toBeNull()

  await page.goBack()
  await expect(page).toHaveURL(/\/highlights$/)
  await expect(highlightsPage(page)).toBeVisible()

  // A passage that is not in the text on screen: the story opens and says so.
  await page.evaluate(
    (gone) => {
      const stored = JSON.parse(localStorage.getItem("highlights-v1"))
      stored.highlights = [{ ...stored.highlights[0], ...gone }]
      localStorage.setItem("highlights-v1", JSON.stringify(stored))
    },
    { quote: "a sentence the story never had", prefix: "", suffix: "" },
  )
  await page.reload()
  await highlightsPage(page).getByRole("button", { name: "a sentence the story never had" }).tap()
  await sheet(page).getByRole("button", { name: "Show in story" }).tap()
  await expectStory(page)
  await expect(page.getByText("Not in the text on screen")).toBeVisible()
  expect(errors).toEqual([])
})

test("HIGHLIGHT-6: export writes a Markdown file and search filters a long list", async ({
  mock,
  openApp,
}) => {
  const app = await open(openApp, mock, { path: "/highlights" })
  const { page, errors } = app
  await seed(
    app,
    Array.from({ length: 13 }, (_, index) =>
      record({
        id: `seed-${index}`,
        quote: `Invented passage number ${index + 1}`,
        note: index === 6 ? "Ring the ferry office on Friday" : "",
        createdAt: 1_700_000_000_000 + index,
      }),
    ),
  )
  const items = highlightsPage(page).locator(".highlight-list__item")
  await expect(items).toHaveCount(13)

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export" }).tap(),
  ])
  expect(download.suggestedFilename()).toMatch(/^newsflux-highlights-\d{4}-\d{2}-\d{2}\.md$/)
  const text = await readFile(await download.path(), "utf8")
  expect(text).toContain("Invented passage number 7")
  expect(text).toContain("Ring the ferry office on Friday")

  const search = page.getByRole("textbox", { name: "Search highlights and notes" })
  await search.fill("ferry office")
  await expect(items).toHaveCount(1)
  await expect(items).toContainText("Invented passage number 7")
  await search.fill("lighthouse")
  await expect(page.getByText("No highlight matches.")).toBeVisible()
  await expect(items).toHaveCount(0)
  expect(errors).toEqual([])
})

test("HIGHLIGHT-7: another account's highlights are neither listed nor drawn", async ({
  mock,
  openApp,
}) => {
  const app = await open(openApp, mock, { path: "/highlights" })
  const { page, errors } = app
  await seed(app, [record({ account: "2:someone-else" })])
  await expect(page.getByRole("heading", { name: "No highlights yet" })).toBeVisible()

  await page.goto("/catch-up/entry/501")
  await expectStory(page)
  // A highlight of one's own is drawn, so the story has been searched; the other one is not.
  await highlight(page, SECOND)
  await expect.poll(() => drawn(page)).toEqual({ plain: 1, noted: 0 })
  expect(await stored(page)).toHaveLength(2)
  await page.reload()
  await expectStory(page)
  await expect.poll(() => drawn(page)).toEqual({ plain: 1, noted: 0 })
  expect(errors).toEqual([])
})

for (const viewport of VIEWPORTS) {
  test(`HIGHLIGHT-8-${viewport.id}: the buttons and the sheet fit the window and can be tapped`, async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await open(openApp, mock, {
      width: viewport.width,
      height: viewport.height,
    })
    await expectStory(page)
    await select(page, FIRST)
    await expect(bar(page)).toBeVisible()
    await expect(bar(page).getByRole("button")).toHaveCount(2)
    await expect.poll(() => misplaced(bar(page))).toEqual([])

    await bar(page).getByRole("button", { name: "Note", exact: true }).tap()
    await expect(sheet(page).getByRole("button", { name: "Done" })).toBeVisible()
    await expect.poll(() => misplaced(sheet(page))).toEqual([])
    expect(errors).toEqual([])
  })
}

test("HIGHLIGHT-9: [touch] on the Duo's right page nothing of highlights crosses the crease @webkit", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock, { path: "/all/entry/501", ...BOOK })
  await expectStory(page)
  await select(page, FIRST)
  await expectRightPage(bar(page))
  await bar(page).getByRole("button", { name: "Note", exact: true }).tap()
  await expectRightPage(sheet(page))
  await sheet(page).getByRole("textbox", { name: "Note" }).fill("Ask at the harbour office.")
  await sheet(page).getByRole("button", { name: "Done" }).tap()
  await expect(sheet(page)).toBeHidden()

  await page.goto("/highlights")
  await expect(highlightsPage(page).locator(".highlight-list__item")).toBeVisible()
  const crossing = () =>
    page.evaluate(
      (fold) =>
        [...document.querySelectorAll("a, button")]
          .filter((node) => {
            const { left, right, width } = node.getBoundingClientRect()
            return width > 0 && left < fold && right > fold && !node.closest("[inert]")
          })
          .map((node) => node.textContent.trim() || node.getAttribute("aria-label")),
      FOLD,
    )
  await expect.poll(crossing).toEqual([])
  expect(errors.filter((message) => message !== WEBKIT_RESIZE_OBSERVER_LOOP)).toEqual([])
})

test("HIGHLIGHT-10: [touch] a story across both pages has the buttons on the right page @webkit", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock, BOOK)
  await expectStory(page)
  await select(page, FIRST)
  await expectRightPage(bar(page))
  await bar(page).getByRole("button", { name: "Highlight", exact: true }).tap()

  await page.goto("/highlights")
  await highlightsPage(page).locator(".highlight-list__item").tap()
  await sheet(page).getByRole("button", { name: "Show in story" }).tap()
  await expect(page).toHaveURL(/\/entry\/501$/)
  await expectStory(page)
  await select(page, SECOND)
  await expectRightPage(bar(page))
  expect(errors.filter((message) => message !== WEBKIT_RESIZE_OBSERVER_LOOP)).toEqual([])
})

test("MAGAZINE-SPREAD-STORY: [touch] a story opened from the spread shows above it @webkit", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock, { path: "/catch-up", ...BOOK })
  const spread = page.locator(".morning-edition--spread")
  await expect(spread).toBeVisible()
  await page.getByTestId("magazine-lead").first().tap()

  const isReaderOnTop = () =>
    page.evaluate(
      ([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest(".article-container")),
      [BOOK.width * 0.75, BOOK.height / 2],
    )
  await expect.poll(isReaderOnTop).toBe(true)
  await expect(spread).toHaveCount(0)

  await page.goBack()
  await expect(spread).toBeVisible()
  expect(errors.filter((message) => message !== WEBKIT_RESIZE_OBSERVER_LOOP)).toEqual([])
})

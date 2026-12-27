import process from "node:process"

import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

const RANKING_BUILD = process.env.VITE_STORY_CANDIDATE_RANKING === "1"

const pill = (page) => page.locator(".story-copies-button")
const sheet = (page) => page.locator(".list-sheet-wrap .arco-modal")
const links = (page) => page.locator(".story-copy")

const shot = async (page, name) => {
  if (process.env.SAME_STORY_2B_SHOTS) {
    await page.screenshot({
      path: `${process.env.SAME_STORY_2B_SHOTS}/${name}.png`,
      animations: "disabled",
      scale: "css",
    })
  }
}

const settings = {
  markReadBy: "manually",
  markReadOnScroll: false,
  showStatus: "all",
  feedTriage: false,
  removeDuplicates: "url",
  showEstimatedReadingTime: true,
  themeMode: "dark",
}

const openFeed21 = async (
  { mock, openApp },
  { width = 420, height = 912, layout = "editorial" } = {},
) => {
  await mock.dataset("lists")
  return openApp({
    path: "/feed/21",
    width,
    height,
    touch: true,
    settings: {
      ...settings,
      articleListLayout: layout,
    },
  })
}

const waitForImages = (page) =>
  page.waitForFunction(() =>
    [...document.querySelectorAll(".entry-list img")].every(
      (img) =>
        img.complete || (img.loading === "lazy" && img.getBoundingClientRect().top > innerHeight),
    ),
  )

const waitForSameStoryCount = async (mock, minimum) => {
  await expect
    .poll(async () => {
      const requests = await mock.sameStoryRequests()
      return requests.length
    })
    .toBeGreaterThanOrEqual(minimum)
}

/** From here on the entry is answered only once the gate opens. */
const answerAfter = (gate, context, entry) =>
  context.route(new RegExp(`/v1/entries/${entry.id}$`), async (route) => {
    await gate
    await route.fulfill({ status: 200, json: entry })
  })

const measureCopyRow = (page, copyId) =>
  sheet(page)
    .locator(`[data-copy-id="${copyId}"]`)
    .evaluate((row) => {
      const rect = (selector) => {
        const box = row.querySelector(selector).getBoundingClientRect()
        return { x: box.x, y: box.y, width: box.width, height: box.height }
      }
      const self = row.getBoundingClientRect()
      return {
        row: { x: self.x, y: self.y, width: self.width, height: self.height },
        name: rect(".story-copy-name"),
        time: rect(".story-copy-time"),
        headline: rect(".story-copy-headline"),
      }
    })

test("SAME-SERVER-1: single source shows Also in from server answer in magazine and rows without growing cards", async ({
  openApp,
  mock,
}) => {
  const now = Date.now()
  const iso = (minutesAgo) => new Date(now - minutesAgo * 60_000).toISOString()
  await mock.sameStory({
    mode: "ok",
    data: {
      stories: {
        504: {
          title: "Rooftop gardens cool a narrow street by two degrees",
          near: 0,
          others: [
            {
              id: 9001,
              feed_id: 27,
              published_at: iso(40),
              title: "Rooftop gardens cool a narrow street by two degrees",
              score: 7.5,
              cosine: 0.91,
              near: 0,
            },
          ],
        },
        517: {
          title: "The bridge painters who start at one end and never finish",
          near: 0,
          others: [
            {
              id: 9002,
              feed_id: 25,
              published_at: iso(30),
              title: "The bridge painters who start at one end and never finish",
              score: 7.2,
              cosine: 0.89,
              near: 0,
            },
            {
              id: 9003,
              feed_id: 23,
              published_at: iso(25),
              title: "The bridge painters who start at one end and never finish",
              score: 6.8,
              cosine: 0.88,
              near: 0,
            },
          ],
        },
      },
    },
  })

  for (const [width, height] of [
    [420, 912],
    [669, 951],
  ]) {
    for (const layout of ["editorial", "column"]) {
      const { context, page, errors } = await openFeed21(
        { mock, openApp },
        { width, height, layout },
      )
      await expect(cards(page).first()).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await waitForImages(page)

      if (RANKING_BUILD) {
        await waitForSameStoryCount(mock, 1)
        const alsoOne = page.getByRole("button", { name: /^Also in Field Lens —/ })
        const alsoTwo = page.getByRole("button", { name: /^Also in 2 sources —/ })
        await expect(alsoOne).toBeAttached()
        await expect(alsoTwo).toBeAttached()
        await expect(alsoOne).toBeVisible()
        if (layout === "editorial") {
          await shot(page, `${width}-magazine`)
        }

        const checks = await pill(page).evaluateAll((buttons) =>
          buttons.map((button) => {
            const card = button.closest(".article-entry-card-shell")
            const rect = card.getBoundingClientRect()
            const target = button.getBoundingClientRect()
            const shape = button.firstElementChild
            const paint = shape.getBoundingClientRect()
            const text = [...shape.children].findLast((child) => child.offsetWidth > 0)
            const line = button.parentElement
            const { fit } = line.dataset
            line.dataset.fit = "none"
            const without = card.getBoundingClientRect().height
            line.dataset.fit = fit
            return {
              title: button.getAttribute("aria-label"),
              inLink: Boolean(button.closest("a")),
              inside:
                paint.left >= rect.left &&
                paint.right <= rect.right &&
                paint.top >= rect.top &&
                paint.bottom <= rect.bottom,
              clipped:
                text.scrollWidth > text.clientWidth + 1 ||
                shape.scrollWidth > shape.clientWidth + 1,
              target: target.height,
              paint: paint.height,
              taller: rect.height - without,
            }
          }),
        )
        expect(checks.length).toBe(2)
        for (const check of checks) {
          expect(check).toMatchObject({
            inLink: false,
            inside: true,
            clipped: false,
            target: 44,
            paint: 24,
          })
          expect(check.taller).toBeLessThanOrEqual(1)
        }
      } else {
        await page.waitForTimeout(700)
        expect(await mock.sameStoryRequests()).toEqual([])
        await expect(pill(page)).toHaveCount(0)
      }

      expect(errors).toEqual([])
      expect(await mock.mutations()).toEqual([])
      await context.close()
    }
  }
})

test("SAME-SERVER-2: sheet shows lines at once, adds unread dot without moving lines, drops 404, opens unloaded copy", async ({
  openApp,
  mock,
}) => {
  const now = Date.now()
  const iso = (minutesAgo) => new Date(now - minutesAgo * 60_000).toISOString()
  await mock.sameStory({
    mode: "ok",
    data: {
      stories: {
        504: {
          title: "Rooftop gardens cool a narrow street by two degrees",
          near: 0,
          others: [
            {
              id: 9001,
              feed_id: 25,
              published_at: iso(40),
              title: "Cooler pavements along the riverfront lanes",
              score: 7.5,
              cosine: 0.91,
              near: 0,
            },
            {
              id: 9002,
              feed_id: 27,
              published_at: iso(35),
              title: "Rooftop gardens cool a narrow street by two degrees",
              score: 7.1,
              cosine: 0.9,
              near: 0,
            },
          ],
        },
      },
    },
  })

  for (const [width, height] of [
    [420, 912],
    [669, 951],
  ]) {
    let releaseFirst
    let releaseSecond
    const firstGate = new Promise((resolve) => {
      releaseFirst = resolve
    })
    const secondGate = new Promise((resolve) => {
      releaseSecond = resolve
    })

    await mock.dataset("lists")
    const { context, page, errors } = await openApp({
      path: null,
      width,
      height,
      touch: true,
      settings: { ...settings, articleListLayout: "editorial" },
    })

    const feeds = await mock.json("/v1/feeds")
    const copy9001 = {
      id: 9001,
      user_id: 1,
      feed_id: 25,
      status: "unread",
      hash: "s9001",
      title: "Cooler pavements along the riverfront lanes",
      url: "https://feed25.example.invalid/story/9001",
      comments_url: "",
      published_at: iso(40),
      created_at: iso(40),
      changed_at: iso(40),
      content: "<p>Full report for copy 9001 from Harbour Notes.</p>",
      author: "Desk",
      share_code: "",
      starred: false,
      reading_time: 3,
      enclosures: [],
      tags: [],
      feed: feeds.find((feed) => feed.id === 25),
    }
    await answerAfter(firstGate, context, copy9001)
    await context.route(/\/v1\/entries\/9002$/, async (route) => {
      await secondGate
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error_message: "Entry not found" }),
      })
    })

    await page.goto("/feed/21")
    await expect(cards(page).first()).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await waitForImages(page)

    if (!RANKING_BUILD) {
      await page.waitForTimeout(700)
      expect(await mock.sameStoryRequests()).toEqual([])
      await expect(pill(page)).toHaveCount(0)
      expect(errors).toEqual([])
      await context.close()
      continue
    }

    const button = page.getByRole("button", { name: /^Also in 2 sources —/ })
    await expect(button).toBeVisible()
    await button.tap()
    await expect(sheet(page)).toBeVisible()

    // Lines appear immediately with icon, name, time and headline, before status resolves.
    await expect(links(page)).toHaveCount(2)
    await expect(sheet(page).locator(".story-copy-dot")).toHaveCount(0)
    await expect(sheet(page).getByText("Harbour Notes")).toBeVisible()
    await expect(sheet(page).getByText("Field Lens")).toBeVisible()
    await expect(sheet(page).getByText("Cooler pavements along the riverfront lanes")).toBeVisible()

    // Wait for the modal's open animation to settle so baseline geometry is steady.
    await page.waitForTimeout(400)
    const before = await measureCopyRow(page, 9001)

    // First entry arrives as unread: dot appears without moving any box.
    releaseFirst()
    await expect(sheet(page).locator(".story-copy-dot")).toHaveCount(1)
    const after = await measureCopyRow(page, 9001)
    for (const part of ["row", "name", "time", "headline"]) {
      expect(Math.abs(after[part].x - before[part].x)).toBeLessThan(0.5)
      expect(Math.abs(after[part].y - before[part].y)).toBeLessThan(0.5)
      expect(Math.abs(after[part].height - before[part].height)).toBeLessThan(0.5)
    }

    await shot(page, `${width}-sheet`)

    // Second entry 404s: its line leaves.
    releaseSecond()
    await expect(links(page)).toHaveCount(1)
    await expect(sheet(page).locator('[data-copy-id="9002"]')).toHaveCount(0)

    if (width === 420) {
      // Reopened, the sheet asks again: a tap before the answer waits for it and opens the copy.
      let releaseTapped
      await sheet(page).getByRole("button", { name: "Close", exact: true }).tap()
      await expect(sheet(page)).toHaveCount(0)
      const tappedGate = new Promise((resolve) => {
        releaseTapped = resolve
      })
      await answerAfter(tappedGate, context, copy9001)
      await button.tap()
      const copy = sheet(page).locator('[data-copy-id="9001"]')
      await expect(copy).toBeVisible()
      await expect(copy.locator(".story-copy-dot")).toHaveCount(0)
      await copy.tap()
      await expect(sheet(page)).toHaveCount(0)
      await expect(page).toHaveURL(/\/feed\/21$/)
      releaseTapped()
    } else {
      await links(page).first().tap()
    }
    await expect(page).toHaveURL(/\/feed\/21\/entry\/9001$/)
    await expect(page.getByText("Full report for copy 9001 from Harbour Notes.")).toBeVisible()

    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
    await context.close()
  }
})

test("SAME-SERVER-3: old server, INDEX_OFF, INDEX_STARTING, garbage and 5s delay leave list unchanged and console clean", async ({
  openApp,
  mock,
}) => {
  const title = "Rooftop gardens cool a narrow street by two degrees"
  const published = new Date(Date.now() - 40 * 60_000).toISOString()
  const other = { id: 9001, feed_id: 27, published_at: published, title, score: 7.5, cosine: 0.91 }
  const data = { stories: { 504: { title, near: 0, others: [{ ...other, near: 0 }] } } }
  // The same answer, in time: what the late one below must not show.
  await mock.sameStory({ mode: "ok", data })
  const inTime = await openFeed21({ mock, openApp })
  await expect(cards(inTime.page).first()).toBeVisible()
  await expect(pill(inTime.page)).toHaveCount(RANKING_BUILD ? 1 : 0)
  await inTime.context.close()
  await mock.sameStory({ mode: "off" })

  const { context, page, errors } = await openFeed21({ mock, openApp })
  const consoleErrors = []
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text())
    }
  })
  await expect(cards(page).first()).toBeVisible()
  const baselineIds = await entryIds(page)
  await expect(pill(page)).toHaveCount(0)
  await context.close()

  for (const setup of [
    { mode: "off" },
    { mode: "starting" },
    { mode: "garbage", data: "{not-json" },
    { mode: "ok", data, delayMs: 5000 },
    { mode: "403" },
    { mode: "404" },
  ]) {
    await mock.sameStory(setup)
    const asked = await mock.sameStoryRequests()
    const run = await openFeed21({ mock, openApp })
    const runConsoleErrors = []
    run.page.on("console", (message) => {
      if (message.type() === "error") {
        runConsoleErrors.push(message.text())
      }
    })
    await expect(cards(run.page).first()).toBeVisible()
    if (RANKING_BUILD && setup.delayMs) {
      await waitForSameStoryCount(mock, asked.length + 1)
      // Past the 4 s deadline and past the answer itself.
      await run.page.waitForTimeout(5400)
    } else {
      await run.page.waitForTimeout(700)
    }
    expect(await entryIds(run.page)).toEqual(baselineIds)
    await expect(pill(run.page)).toHaveCount(0)
    expect(run.errors).toEqual([])
    const appErrors =
      setup.mode === "403" || setup.mode === "404"
        ? runConsoleErrors.filter((text) => !text.startsWith("Failed to load resource:"))
        : runConsoleErrors
    expect(appErrors, JSON.stringify(setup)).toEqual([])
    await run.context.close()
  }
  expect(errors).toEqual([])
  expect(consoleErrors).toEqual([])
})

test("SAME-SERVER-4: second page asks only for its own ids, and returning within 10 minutes asks nothing", async ({
  openApp,
  mock,
}) => {
  await mock.sameStory({ mode: "ok", data: { stories: {} } })
  const { context, page, errors } = await openApp({
    path: "/all",
    width: 1280,
    height: 500,
    settings: {
      ...settings,
      pageSize: 30,
      removeDuplicates: "none",
      articleListLayout: "card",
    },
  })
  await expect(cards(page).first()).toBeVisible()

  if (!RANKING_BUILD) {
    await page.waitForTimeout(700)
    expect(await mock.sameStoryRequests()).toEqual([])
    expect(errors).toEqual([])
    await context.close()
    return
  }

  await waitForSameStoryCount(mock, 1)
  const requestsAfterPage1 = await mock.sameStoryRequests()
  expect(requestsAfterPage1.length).toBe(1)
  const firstBatch = requestsAfterPage1[0].ids
  expect(firstBatch.length).toBe(30)

  // Scroll down so LoadMoreSentinel fetches page 2.
  await page.evaluate(() => {
    const scroller = document.querySelector(".entry-list .simplebar-content-wrapper")
    if (scroller) {
      scroller.scrollTop = scroller.scrollHeight
    }
  })
  await waitForSameStoryCount(mock, 2)
  const requestsAfterPage2 = await mock.sameStoryRequests()
  expect(requestsAfterPage2.length).toBe(2)
  const secondBatch = requestsAfterPage2[1].ids
  expect(secondBatch.length).toBe(29)
  for (const id of secondBatch) {
    expect(firstBatch).not.toContain(id)
  }

  // Leave /all to History and return in-app within 10 minutes: /all asks nothing new.
  await page.locator('nav a[href="/history"]').click()
  await expect(page).toHaveURL(/\/history$/)
  await expect(cards(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/all$/)
  await expect(cards(page).first()).toBeVisible()
  await page.waitForTimeout(700)
  const finalRequests = await mock.sameStoryRequests()
  expect(finalRequests.length).toBe(2)
  expect(errors).toEqual([])
  await context.close()
})

test("SAME-SERVER-5: pairs failing the rule show nothing", async ({ openApp, mock }) => {
  const runningTitle = "Canal boats carry the early shift across the old harbour"
  const now = Date.now()
  const iso = (hoursAgo) => new Date(now - hoursAgo * 3_600_000).toISOString()
  await mock.sameStory({
    mode: "ok",
    data: {
      stories: {
        504: {
          title: "Rooftop gardens cool a narrow street by two degrees",
          near: 0,
          others: [
            // Score < 5
            {
              id: 9101,
              feed_id: 25,
              published_at: iso(2),
              title: "Rooftop gardens cool a narrow street by two degrees",
              score: 4.99,
              cosine: 0.95,
              near: 0,
            },
            // Cosine < 0.75 and low headline similarity
            {
              id: 9102,
              feed_id: 25,
              published_at: iso(2),
              title: "Harbour authority publishes annual shipping schedule",
              score: 8,
              cosine: 0.74,
              near: 0,
            },
            // Headline conflict (negation)
            {
              id: 9103,
              feed_id: 25,
              published_at: iso(2),
              title: "Rooftop gardens fail to cool a narrow street by two degrees",
              score: 8,
              cosine: 0.95,
              near: 0,
            },
            // near >= 10
            {
              id: 9104,
              feed_id: 25,
              published_at: iso(2),
              title: "Rooftop gardens cool a narrow street by two degrees",
              score: 8,
              cosine: 0.95,
              near: 10,
            },
            // Own piece
            {
              id: 9105,
              feed_id: 25,
              published_at: iso(2),
              title: "Opinião: Rooftop gardens cool a narrow street by two degrees",
              score: 8,
              cosine: 0.95,
              near: 0,
            },
            // > 72 h apart
            {
              id: 9106,
              feed_id: 25,
              published_at: iso(80),
              title: "Rooftop gardens cool a narrow street by two degrees",
              score: 8,
              cosine: 0.95,
              near: 0,
            },
            // Unknown feed not in catalogue
            {
              id: 9107,
              feed_id: 999,
              published_at: iso(2),
              title: "Rooftop gardens cool a narrow street by two degrees",
              score: 8,
              cosine: 0.95,
              near: 0,
            },
            // Video source feed (youtube.com)
            {
              id: 9109,
              feed_id: 27,
              published_at: iso(2),
              title: "Rooftop gardens cool a narrow street by two degrees",
              score: 8,
              cosine: 0.95,
              near: 0,
            },
          ],
        },
        // Another source ran it twice, days apart: running coverage
        501: {
          title: runningTitle,
          near: 0,
          others: [2, 30].map((hours, index) => ({
            id: 9111 + index,
            feed_id: 23,
            published_at: iso(hours),
            title: runningTitle,
            score: 8,
            cosine: 0.95,
            near: 0,
          })),
        },
        // The one pair that passes, in the same answer
        511: {
          title: "Street lamps that dim when the last bus has gone",
          near: 0,
          others: [
            {
              id: 9110,
              feed_id: 25,
              published_at: iso(2),
              title: "Street lamps that dim when the last bus has gone",
              score: 8,
              cosine: 0.95,
              near: 0,
            },
          ],
        },
        // entry near >= 10
        517: {
          title: "The bridge painters who start at one end and never finish",
          near: 10,
          others: [
            {
              id: 9108,
              feed_id: 25,
              published_at: iso(2),
              title: "The bridge painters who start at one end and never finish",
              score: 8,
              cosine: 0.95,
              near: 0,
            },
          ],
        },
      },
    },
  })

  await mock.dataset("lists")
  const { context, page, errors } = await openApp({
    path: null,
    width: 420,
    height: 912,
    touch: true,
    settings: { ...settings, articleListLayout: "editorial" },
  })
  // Mark feed 27 as a YouTube video source in the catalogue for this scenario.
  await context.route(/\/v1\/feeds$/, async (route) => {
    const response = await route.fetch()
    const feeds = await response.json()
    for (const feed of feeds) {
      if (feed.id === 27) {
        feed.feed_url = "https://www.youtube.com/feeds/videos.xml?channel_id=UCtest"
      }
    }
    await route.fulfill({ response, json: feeds })
  })
  await page.goto("/feed/21")
  await expect(cards(page).first()).toBeVisible()
  if (RANKING_BUILD) {
    await expect(
      page.getByRole("button", { name: /^Also in Harbour Notes — Street lamps that dim/ }),
    ).toBeAttached()
    await expect(pill(page)).toHaveCount(1)
  } else {
    await page.waitForTimeout(700)
    await expect(pill(page)).toHaveCount(0)
  }
  expect(errors).toEqual([])
  await context.close()
})

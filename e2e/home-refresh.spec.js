import { horizontalOverflow } from "./support/app.js"
import { box, IPHONE_UA, LANDSCAPE } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { waitForCopy } from "./support/offline.js"
import { dispatchDrag, dispatchPull } from "./support/touch.js"

/*
 * HOME-REFRESH — Home says how old the order on the screen is, beside its name, and a tap on that
 * or a pull makes a new one with the newest stories on top (owner's request of 2026-12-29). Coming
 * back to Home does the same by itself, but only at the top of a page older than a quarter of an
 * hour: nothing ever moves under a reader.
 */

const MINUTE = 60_000
const AIR = { width: 420, height: 912 }
const DUO_OPEN = { ...LANDSCAPE, userAgent: IPHONE_UA }
const CREASE = [467, 483]
const HEADER = ".search-and-sort-bar"

const label = (page) => page.getByTestId("home-refresh")
const scroller = (page) => page.locator(".home-editorial-scroll")
const pill = (page) => page.locator(".home-editorial .pull-to-refresh-label")
const listRequests = async (mock) => {
  const hits = await mock.requests()
  return hits.filter((hit) => /entries\?.*status=unread/u.test(hit)).length
}
/** Home asked for the list again since `asked` requests, and drew the answer. */
const settled = async (page, mock, asked) => {
  await expect.poll(() => listRequests(mock)).toBeGreaterThan(asked)
  await expect(label(page)).not.toHaveAttribute("aria-disabled", "true")
}
const scrollTop = (page) => scroller(page).evaluate((node) => Math.round(node.scrollTop))
const scrollTo = (page, top) =>
  scroller(page).evaluate((node, value) => {
    node.scrollTop = value
  }, top)

/** The stories of Home in the order they are read, each once. */
const order = (page) =>
  page
    .locator(".home-editorial :is(a[data-entry-id], a.home-essentials-title)")
    .evaluateAll((links) => [
      ...new Set(links.map((link) => Number(link.dataset.entryId ?? link.href.split("/").at(-1)))),
    ])

const newest = async (mock) => {
  const { entries } = await mock.json("/v1/entries?limit=100&order=published_at&direction=desc")
  return entries.map(({ id }) => id)
}

const openHome = async (
  { mock, openApp },
  { expected = "just now", size = AIR, ...options } = {},
) => {
  await mock.dataset("morning")
  const app = await openApp({
    path: null,
    touch: true,
    settings: { markReadBy: "manually" },
    ...size,
    ...options,
  })
  await app.page.clock.install()
  await app.page.goto("/")
  await expect(label(app.page)).toContainText(expected)
  return app
}

/** The app left and opened again `minutes` later. */
const comeBack = async (page, minutes) => {
  await page.evaluate(() => dispatchEvent(new Event("blur")))
  await page.clock.fastForward(minutes * MINUTE)
  await page.evaluate(() => dispatchEvent(new Event("focus")))
}

/** Three stories just out, from three sources. */
const publish = async (mock) => {
  for (const feed of [1, 2, 3]) {
    await mock.inject(1, { feed, title: `Just out ${feed}` })
  }
  const ids = await newest(mock)
  return ids.slice(0, 3)
}

/** The first stories of Home, by id. */
const top = async (page, count) => {
  const ids = await order(page)
  return ids.slice(0, count)
}
const ascending = (ids) => ids.toSorted((a, b) => a - b)

const expectOnTop = (page, ids) =>
  expect
    .poll(async () => {
      const first = await top(page, ids.length)
      return ascending(first)
    })
    .toEqual(ascending(ids))

test("HOME-REFRESH-1: a tap brings the newest stories to the top and starts the time again", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openHome({ mock, openApp })
  await page.clock.fastForward(5 * MINUTE)
  await expect(label(page)).toHaveAccessibleName(/5 min ago/u)
  const before = await order(page)
  const readBefore = await mock.readIds()
  const fresh = await publish(mock)
  await scrollTo(page, 700)

  await label(page).tap()
  await expectOnTop(page, fresh)
  expect(await scrollTop(page)).toBe(0)
  await expect(label(page)).toHaveAccessibleName(/just now/u)
  // Nothing that was there is lost.
  expect(await order(page)).toEqual(expect.arrayContaining(before))
  expect(await mock.readIds()).toEqual(readBefore)
  expect(errors).toEqual([])
})

for (const [name, size] of [
  ["420", AIR],
  ["951", DUO_OPEN],
]) {
  test(`HOME-REFRESH-2-${name}: so does a pull from the top, over one page of the open book`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openHome({ mock, openApp }, { size })
    const fresh = await publish(mock)

    await dispatchPull(page, {
      fromY: 220,
      toY: 520,
      whileHeld: async () => {
        await expect(pill(page)).toHaveText("Release to refresh")
        const { bottom, left, right } = await box(pill(page))
        // The page makes room for it.
        const content = await box(page.locator(".home-editorial-content"))
        expect(bottom).toBeLessThanOrEqual(content.top)
        expect(left).toBeGreaterThanOrEqual(0)
        expect(right).toBeLessThanOrEqual(name === "951" ? CREASE[0] : size.width)
      },
    })
    await expectOnTop(page, fresh)
    await expect(pill(page)).toHaveCount(0)

    // A short pull, or one that starts further down the page, asks for nothing.
    const asked = await listRequests(mock)
    await dispatchPull(page, { fromY: 220, toY: 240 })
    await scrollTo(page, 400)
    await dispatchPull(page, { fromY: 220, toY: 520 })
    await expect(pill(page)).toHaveCount(0)
    expect(await listRequests(mock)).toBe(asked)
  })
}

test("HOME-REFRESH-3: coming back to the top of an old Home finds the newest on top; to a recent one, the same order", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome({ mock, openApp })
  const before = await order(page)
  const first = await publish(mock)

  let asked = await listRequests(mock)
  await comeBack(page, 5)
  await settled(page, mock, asked)
  await expect(label(page)).toHaveAccessibleName(/5 min ago/u)
  await expect
    .poll(async () => {
      const ids = await order(page)
      return ascending(ids)
    })
    .toEqual(ascending([...before, ...first]))
  expect(await top(page, 3)).toEqual(before.slice(0, 3))

  asked = await listRequests(mock)
  await comeBack(page, 15)
  await settled(page, mock, asked)
  await expectOnTop(page, first)
  await expect(label(page)).toHaveAccessibleName(/just now/u)
})

test("HOME-REFRESH-4: coming back in the middle of the page moves nothing and keeps the old time", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome({ mock, openApp })
  const before = await order(page)
  const fresh = await publish(mock)
  await scrollTo(page, 700)

  const asked = await listRequests(mock)
  await comeBack(page, 40)
  await settled(page, mock, asked)
  await expect(label(page)).toHaveAccessibleName(/40 min ago/u)
  expect(await scrollTop(page)).toBe(700)
  // The new stories are there, after the ones being read.
  await expect.poll(() => order(page)).toHaveLength(before.length + fresh.length)
  expect(await top(page, before.length)).toEqual(before)

  await label(page).tap()
  await expectOnTop(page, fresh)
  expect(await scrollTop(page)).toBe(0)
})

test("HOME-REFRESH-5: a refresh that fails says so where it was asked and leaves the page as it was", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome({ mock, openApp })
  const before = await order(page)
  const fresh = await publish(mock)
  await page.clock.fastForward(20 * MINUTE)

  await mock.fault("entries", "500")
  await label(page).tap()
  await expect(label(page)).toHaveAccessibleName("Updated 20 min ago, Refresh failed, Retry")
  expect(await order(page)).toEqual(before)

  // The time is the one of the order on the screen, whatever failed since.
  await mock.fault("entries", "ok")
  await label(page).tap()
  await expectOnTop(page, fresh)
  await expect(label(page)).toHaveAccessibleName(/just now/u)
})

test("HOME-REFRESH-6: without the server, the order and its time stay", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openHome(
    { mock, openApp },
    // The offline copy is only kept under a controlling service worker.
    { serviceWorkers: "allow" },
  )
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(label(page)).toContainText("just now")
  await waitForCopy(page)
  const before = await order(page)
  await page.clock.fastForward(20 * MINUTE)

  await context.route(`${mock.url}/**`, (route) => route.abort("connectionrefused"))
  await label(page).tap()
  await expect(page.locator(".offline-status")).toBeVisible()
  await expect(label(page)).not.toHaveAttribute("aria-disabled", "true")
  await expect(label(page)).toHaveAccessibleName(/20 min ago/u)
  expect(await order(page)).toEqual(before)
})

test("HOME-REFRESH-7: on the open Duo, a refresh of the left page leaves the story of the right one", async ({
  mock,
  openApp,
}) => {
  const { page } = await openHome({ mock, openApp }, { size: DUO_OPEN })
  await page.locator(".home-editorial a[data-entry-id]").first().tap()
  await expect(page.locator(".article-container")).toHaveClass(/article-container-docked/u)
  const headline = await page.locator(".article-container h1").textContent()
  const fresh = await publish(mock)

  await expect(label(page)).toBeVisible()
  const { right } = await box(label(page))
  expect(right).toBeLessThanOrEqual(CREASE[0])
  await label(page).tap()
  await expectOnTop(page, fresh)
  await expect(page.locator(".article-container h1")).toHaveText(headline)
})

/** What the button shows, as the reader sees it. */
const shownText = (page) =>
  label(page)
    .locator(".home-refresh-text")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.checkVisibility())
        .map((node) => node.textContent)
        .join("|"),
    )

const checkRoom = async (page, { ownLine = false } = {}) => {
  const target = await box(label(page))
  expect(target.width).toBeGreaterThanOrEqual(44)
  expect(target.height).toBeGreaterThanOrEqual(44)
  // Clear of the name and of the controls beside it, and the header no taller for it: only a failure
  // with no room beside the name has a line of its own, under them all.
  const { others, tall, without } = await page.locator(HEADER).evaluate((header) => {
    const button = header.querySelector("[data-testid=home-refresh]")
    const { height } = header.getBoundingClientRect()
    const around = [...header.querySelectorAll("button, a")]
      .filter((node) => node !== button && node.checkVisibility())
      .map((node) => node.getBoundingClientRect().toJSON())
    button.style.display = "none"
    const { height: alone } = header.getBoundingClientRect()
    button.style.display = ""
    return { others: around, tall: height, without: alone }
  })
  for (const { bottom, left, right } of others) {
    const isBeside = target.right <= left + 0.5 || target.left >= right - 0.5
    expect(ownLine ? target.top >= bottom - 0.5 : isBeside).toBe(true)
  }
  if (!ownLine) {
    expect(tall).toBe(without)
  }
  expect(await horizontalOverflow(page)).toBe(false)
}

/** Waits for the window's new layout, which takes a few frames after a resize. */
const expectRoom = (page, options) =>
  expect(() => checkRoom(page, options)).toPass({ timeout: 5000 })

test("HOME-REFRESH-8: the time is whole and easy to touch on every window, and the header no taller", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openHome({ mock, openApp })
  await page.clock.fastForward(44 * MINUTE)
  await expect(label(page)).toHaveAccessibleName("Updated 44 min ago, Refresh")

  for (const [width, height, shown] of [
    [320, 700, ""],
    [382, 800, "44 min"],
    [420, 912, "44 min ago"],
    [466, 678, "Updated 44 min ago"],
    [475, 751, "Updated 44 min ago"],
    [669, 951, "Updated 44 min ago"],
    [933, 704, "Updated 44 min ago"],
    [951, 669, "Updated 44 min ago"],
    [1440, 900, "Updated 44 min ago"],
  ]) {
    await test.step(`${width}`, async () => {
      await page.setViewportSize({ width, height })
      await expect.poll(() => shownText(page)).toBe(shown)
      await expectRoom(page)
    })
  }

  // With an Undo beside it on the narrowest one, the icon is still there, and the page's name is
  // only read out.
  await page.setViewportSize({ width: 320, height: 700 })
  const row = page.locator(".entry-swipe-enabled").first()
  await row.scrollIntoViewIfNeeded()
  const { bottom, top: rowTop } = await box(row)
  const y = (rowTop + bottom) / 2
  await dispatchDrag(page, { from: { x: 60, y }, stepMs: 16, to: { x: 270, y } })
  await expect(page.locator(HEADER).getByRole("button", { name: "Undo" })).toBeVisible()
  await expect(label(page)).toBeVisible()
  await expectRoom(page)
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeAttached()

  // The closed iPhone Duo, with its strip of controls at the right.
  await page.setViewportSize({ width: 466, height: 678 })
  const cdp = await context.newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { right: 84 } })
  await expect.poll(() => shownText(page)).toBe("44 min")
  await expectRoom(page)
  await mock.fault("entries", "500")
  await label(page).tap()
  await expect.poll(() => shownText(page)).toBe("Updated 44 min ago · Refresh failed")
  await expectRoom(page, { ownLine: true })
})

test("HOME-REFRESH-9: in Portuguese too, also in its longest form", async ({ mock, openApp }) => {
  const { page } = await openHome(
    { mock, openApp },
    { expected: "agora mesmo", settings: { language: "pt-BR", markReadBy: "manually" } },
  )
  for (const [width, height, shown] of [
    [420, 912, "agora mesmo"],
    [466, 678, "agora mesmo"],
    [669, 951, "Atualizado: agora mesmo"],
  ]) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => shownText(page)).toBe(shown)
    await expectRoom(page)
  }
  await page.setViewportSize({ width: 420, height: 912 })
  await mock.fault("entries", "500")
  await label(page).tap()
  for (const [width, height, shown, ownLine] of [
    [320, 700, "Atualizado: agora mesmo · Atualização falhou", true],
    [420, 912, "Falhou · agora", false],
    [669, 951, "Atualizado: agora mesmo · Atualização falhou", false],
  ]) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => shownText(page)).toBe(shown)
    await expectRoom(page, { ownLine })
  }
  // What is seen is part of what is said.
  await expect(label(page)).toHaveAccessibleName(
    "Atualizado: agora mesmo, Atualização falhou, Tentar novamente",
  )
})

const LIST = /\/v1\/entries\?.*status=unread/u

/** Keeps the answers to `address` until the function it gives is called. */
const hold = async (context, address) => {
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await context.route(address, async (route) => {
    await held
    await route.continue()
  })
  return release
}

test.describe("with Essentials", () => {
  test.use({ essentials: true })

  test("HOME-REFRESH-10: Essentials keep their stories and their places too, until the next edition", async ({
    mock,
    openApp,
  }) => {
    const { page } = await openHome({ mock, openApp })
    await expect(page.locator("a.home-essentials-title").first()).toBeVisible()
    const before = await order(page)
    const fresh = await publish(mock)
    await scrollTo(page, 700)

    const asked = await listRequests(mock)
    await comeBack(page, 5)
    await settled(page, mock, asked)
    await expect.poll(() => order(page)).toEqual(expect.arrayContaining(fresh))
    expect(await top(page, before.length)).toEqual(before)
    expect(await scrollTop(page)).toBe(700)

    // The next one ranks them all again: the new ones are in Essentials or in Highlights.
    await label(page).tap()
    await expect.poll(() => top(page, 8)).toEqual(expect.arrayContaining(fresh))
    expect(await scrollTop(page)).toBe(0)
  })

  test("HOME-REFRESH-16: a story of Highlights keeps its place once it is read, one that filled in for Essentials too", async ({
    mock,
    openApp,
  }) => {
    const { page } = await openHome({ mock, openApp }, { settings: { markReadBy: "view" } })
    const highlights = page.locator(".home-highlights a.article-entry")
    await expect(highlights).toHaveCount(3)
    const idsOf = () =>
      highlights.evaluateAll((links) => links.map(({ dataset }) => Number(dataset.entryId)))
    const ids = await idsOf()
    const before = await order(page)

    for (const id of ids) {
      await page.locator(`.home-highlights a[data-entry-id="${id}"]`).tap()
      await expect(page).toHaveURL(new RegExp(`/entry/${id}$`, "u"))
      await expect.poll(() => mock.readIds()).toContain(id)
      await page.goBack()
      await expect(highlights.first()).toBeVisible()
      expect(await idsOf()).toEqual(ids)
      expect(await order(page)).toEqual(before)
    }
  })
})

test("HOME-REFRESH-11: a refresh is over with its list, whatever else is still on its way", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openHome({ mock, openApp })
  const before = await order(page)
  const fresh = await publish(mock)
  const releaseSources = await hold(context, /\/v1\/feeds(?:\/counters)?$/u)

  // It failed: coming back later is not the refresh asked for before.
  await mock.fault("entries", "500")
  await label(page).tap()
  await expect(label(page)).toHaveAccessibleName("Updated just now, Refresh failed, Retry")
  await mock.fault("entries", "ok")
  await scrollTo(page, 700)
  let asked = await listRequests(mock)
  await comeBack(page, 5)
  await settled(page, mock, asked)
  await expect(label(page)).toHaveAccessibleName(/5 min ago/u)
  expect(await scrollTop(page)).toBe(700)
  expect(await top(page, before.length)).toEqual(before)

  // And the end of the first one does not call off the second.
  await mock.fault("entries", "500")
  await label(page).tap()
  await expect(label(page)).toHaveAccessibleName("Updated 5 min ago, Refresh failed, Retry")
  await mock.fault("entries", "ok")
  const releaseList = await hold(context, LIST)
  asked = await listRequests(mock)
  await label(page).tap()
  releaseSources()
  await page.waitForTimeout(300)
  releaseList()
  await settled(page, mock, asked)
  await expectOnTop(page, fresh)
  expect(await scrollTop(page)).toBe(0)
})

test("HOME-REFRESH-12: whether an old Home is made again is decided when the answer arrives", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openHome({ mock, openApp })
  const before = await order(page)
  const fresh = await publish(mock)

  // The reader went down the page while it loaded: nothing moves.
  let release = await hold(context, LIST)
  await comeBack(page, 20)
  await expect(label(page)).toHaveAttribute("aria-disabled", "true")
  await scrollTo(page, 700)
  release()
  await expect(label(page)).toHaveAccessibleName(/20 min ago/u)
  expect(await scrollTop(page)).toBe(700)
  expect(await top(page, before.length)).toEqual(before)

  // And went back to the top: there is nothing to keep in place.
  await context.unroute(LIST)
  release = await hold(context, LIST)
  await comeBack(page, 5)
  await expect(label(page)).toHaveAttribute("aria-disabled", "true")
  await scrollTo(page, 0)
  release()
  await expectOnTop(page, fresh)
  await expect(label(page)).toHaveAccessibleName(/just now/u)
})

test("HOME-REFRESH-13: getting the server back moves nothing either, and the time is still the one of the order", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openHome({ mock, openApp }, { serviceWorkers: "allow" })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(label(page)).toContainText("just now")
  await waitForCopy(page)
  const before = await order(page)
  const fresh = await publish(mock)
  await scrollTo(page, 700)

  await context.route(`${mock.url}/**`, (route) => route.abort("connectionrefused"))
  await page.clock.fastForward(5 * MINUTE)
  await label(page).tap()
  await expect(page.locator(".offline-status")).toBeVisible()
  await expect(label(page)).toHaveAccessibleName(/5 min ago/u)

  await page.clock.fastForward(2 * MINUTE)
  await context.unroute(`${mock.url}/**`)
  await page.evaluate(() => dispatchEvent(new Event("online")))
  await expect(page.locator(".offline-status")).toHaveCount(0)
  await expect.poll(() => order(page)).toEqual(expect.arrayContaining(fresh))
  await expect(label(page)).toHaveAccessibleName(/7 min ago/u)
  expect(await scrollTop(page)).toBe(700)
  expect(await top(page, before.length)).toEqual(before)
})

test("HOME-REFRESH-14: a pull while Home reloads by itself is answered by that load", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openHome({ mock, openApp })
  const before = await order(page)
  const fresh = await publish(mock)
  const releaseList = await hold(context, LIST)
  const releaseSources = await hold(context, /\/v1\/feeds(?:\/counters)?$/u)

  // Five minutes are too few for a new edition, unless the reader asks for one.
  const asked = await listRequests(mock)
  await comeBack(page, 5)
  await expect(label(page)).toHaveAttribute("aria-disabled", "true")
  await dispatchPull(page, { fromY: 220, toY: 520 })
  await expect(pill(page)).toHaveText("Refreshing")
  expect(await top(page, before.length)).toEqual(before)
  releaseList()
  await settled(page, mock, asked)
  await expectOnTop(page, fresh)
  await expect(label(page)).toHaveAccessibleName(/just now/u)
  // And it is over with its list, though the sources are still on their way.
  await expect(pill(page)).toHaveCount(0)
  releaseSources()
})

test("HOME-REFRESH-15: Retry on a first load that failed says it is loading, not that all is read", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { context, page } = await openApp({
    path: "/all",
    touch: true,
    settings: { markReadBy: "manually" },
    ...AIR,
  })
  await expect(page.locator("a[data-entry-id]").first()).toBeVisible()
  await mock.fault("entries", "500")
  await page.locator('.compact-nav-items [data-nav-key="home"]').click()
  const home = page.locator(".home-editorial")
  const retry = home.getByRole("button", { name: "Retry", exact: true })
  await expect(retry).toBeVisible()

  await mock.fault("entries", "ok")
  const releaseList = await hold(context, LIST)
  await retry.click()
  await expect(home).toHaveAttribute("aria-busy", "true")
  await expect(home).not.toContainText("caught up")
  releaseList()
  await expect(home.locator("a[data-entry-id]").first()).toBeVisible()
  await expect(label(page)).toHaveAccessibleName(/just now/u)
})

import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

/**
 * NF-E01 residual validation (closes the open items of PR #295 / #299).
 *
 * Invariant under test: duplicate presentation is a view-only projection. Opening, closing or
 * navigating sheets must never send a read/unread change to Miniflux; only
 * explicit user actions may. They act on what the user chose and, unless "Read a story once, in
 * every source" is off, on its copies: reading one version reads them all (owner, 27 December 2026).
 *
 * The synthetic Miniflux records every `PUT /v1/entries` as a mutation, so "no implicit mutation"
 * is asserted as `mock.mutations()` staying empty. Duplicates are matched by title (the setting
 * `removeDuplicates: "title"`), so the fixtures give distinct entries from different feeds the same
 * title. Newest first, the seeded head of the list is: A1 A2 A3 (one story), U (unique), B1 B2.
 */

const TITLE_A = "Duplicate story A"
const TITLE_B = "Duplicate story B"
const SETTINGS = {
  removeDuplicates: "title",
  // Feed triage has its own spec (e2e/feed-triage.spec.js); these scenarios validate the
  // duplicate projection itself, so the triage pass stays off here.
  feedTriage: false,
  markReadBy: "manually",
  markReadOnScroll: false,
  showStatus: "all",
}

const seedDuplicates = async (mock) => {
  await mock.inject(1, { title: TITLE_A, feed: 2, age: 1 })
  await mock.inject(1, { title: TITLE_A, feed: 3, age: 2 })
  await mock.inject(1, { title: TITLE_A, feed: 5, age: 3 })
  await mock.inject(1, { feed: 3, age: 4 })
  await mock.inject(1, { title: TITLE_B, feed: 4, age: 6 })
  await mock.inject(1, { title: TITLE_B, feed: 6, age: 7 })
  const { entries } = await mock.json(
    "/v1/entries?limit=6&order=published_at&direction=desc&status=unread",
  )
  const ids = entries.map(({ id }) => id)
  return { all: ids, A: ids.slice(0, 3), U: ids[3], B: ids.slice(4, 6) }
}

const showButton = (page, count) =>
  page.getByRole("button", {
    name:
      count === 2
        ? /^Also in 2 sources — Duplicate story/
        : /^Also in (Gama Econ|Zeta Brasil) — Duplicate story/,
  })
const closeButton = (page) => page.locator(".list-sheet-wrap .accessible-modal-close-button")
const copies = (page) => page.locator(".story-copy")
const expectCopies = async (page, ids) => {
  await expect(copies(page)).toHaveCount(ids.length)
  expect(
    await copies(page).evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.copyId))),
  ).toEqual(ids)
}
const close = async (page) => {
  await closeButton(page).click()
  await expect(copies(page)).toHaveCount(0)
}
const versions = async (page, id) => {
  await page
    .locator(`a.article-entry[data-entry-id="${id}"]`)
    .dispatchEvent("contextmenu", { button: 2 })
  await page.getByText("Other versions", { exact: true }).click()
}

const firstIds = async (page, count) => {
  const ids = await entryIds(page)
  return ids.slice(0, count)
}

const expectNoMutations = async (mock) => {
  expect(await mock.mutations()).toEqual([])
  expect(await mock.readIds()).toEqual([])
}

const openList = async (openApp, options = {}) => {
  const { settings, ...rest } = options
  const app = await openApp({ path: "/all", settings: { ...SETTINGS, ...settings }, ...rest })
  await expect(cards(app.page).first()).toBeVisible()
  return app
}

test.describe("NF-E01 duplicate presentation integrity", () => {
  test("NF-E01-DUP-1: load, inspect and close never mutate read state and keep canonical order", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    const { page } = await openList(openApp)

    // Collapsed: only the canonical (newest) entry of each group, in unchanged chronological order.
    await expect(showButton(page, 2)).toBeVisible()
    await expect(showButton(page, 1)).toBeVisible()
    expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])

    await showButton(page, 2).click()
    await expectCopies(page, seed.A.slice(1))
    expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])
    await close(page)
    await showButton(page, 1).click()
    await expectCopies(page, seed.B.slice(1))
    await close(page)
    expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])
    await expectNoMutations(mock)
  })

  test("NF-E01-DUP-2: all three layouts group, reveal and stay read-state neutral", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    for (const articleListLayout of ["column", "card", "list"]) {
      const { page } = await openList(openApp, { settings: { articleListLayout } })
      await expect(showButton(page, 2)).toBeVisible()
      expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])
      await showButton(page, 2).click()
      await expectCopies(page, seed.A.slice(1))
      await close(page)
      expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])
    }
    await expectNoMutations(mock)
  })

  test("NF-E01-DUP-3: keyboard and touch operate groups without mutations", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    const keyboard = await openList(openApp)
    const control = showButton(keyboard.page, 2)
    await control.focus()
    await keyboard.page.keyboard.press("Enter")
    await expectCopies(keyboard.page, seed.A.slice(1))
    await closeButton(keyboard.page).focus()
    await keyboard.page.keyboard.press("Space")
    await expect(showButton(keyboard.page, 2)).toBeFocused()
    expect(await firstIds(keyboard.page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])

    const touch = await openList(openApp, { touch: true, width: 390, height: 844 })
    await showButton(touch.page, 2).tap()
    await expectCopies(touch.page, seed.A.slice(1))
    await closeButton(touch.page).tap()
    expect(await firstIds(touch.page, 2)).toEqual([seed.A[0], seed.U])
    await expectNoMutations(mock)
  })

  test("NF-E01-DUP-4: reader previous/next follows displayed entries; the sheet opens each hidden entry", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    const { page } = await openList(openApp)
    const openEntry = (id) => page.locator(`a.article-entry[data-entry-id="${id}"]`).click()
    const activeId = () => page.evaluate(() => new URL(location.href).pathname)

    await openEntry(seed.A[0])
    await expect(page.getByRole("button", { name: "Back to list" }).first()).toBeVisible()
    const startPath = await activeId()
    await page.keyboard.press("j")
    // The hidden duplicates A2/A3 are skipped: the next displayed entry is U, then B1.
    await expect.poll(activeId).not.toBe(startPath)
    expect(await activeId()).toContain(String(seed.U))
    await page.keyboard.press("j")
    await expect.poll(activeId).toContain(String(seed.B[0]))
    await page.keyboard.press("k")
    await expect.poll(activeId).toContain(String(seed.U))
    await page.keyboard.press("k")
    await expect.poll(activeId).toContain(String(seed.A[0]))
    await expectNoMutations(mock)

    for (const id of seed.A.slice(1)) {
      await page.getByRole("button", { name: "Back to list" }).first().click()
      await showButton(page, 2).click()
      await page.locator(`[data-copy-id="${id}"]`).click()
      await expect.poll(activeId).toContain(String(id))
      // A hidden copy stands where its card is: the card is marked, and next and previous go on from there.
      await expect(page.locator(`a.article-entry[data-entry-id="${seed.A[0]}"]`)).toHaveClass(
        /\bselected\b/,
      )
      await expect(page.locator(".list-sheet-wrap")).toBeHidden() // an open dialog takes the keys
      await page.keyboard.press("j")
      await expect.poll(activeId).toContain(String(seed.U))
      await page.keyboard.press("k")
      await expect.poll(activeId).toContain(String(seed.A[0]))
    }
    await expectNoMutations(mock)
  })

  test("NF-E01-DUP-5: virtualized scrolling in every layout keeps groups and sends nothing", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    await mock.inject(60, { age: 10 })
    for (const articleListLayout of ["column", "card", "list"]) {
      const { page } = await openList(openApp, {
        settings: { articleListLayout, markReadOnScroll: false },
      })
      const list = page.locator(
        ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper",
      )
      await showButton(page, 2).click()
      await expectCopies(page, seed.A.slice(1))
      await close(page)
      await list.hover()
      for (let step = 0; step < 4; step += 1) {
        await page.mouse.wheel(0, 900)
      }
      // All four have landed: a late one would move the list again after the return to the top.
      await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThanOrEqual(3600)
      // Scrolling the group out of the virtualized window and back keeps every link intact.
      await list.evaluate((node) => {
        node.scrollTop = 0
      })
      // The jump back renders the top rows on a later frame; wait for the group's card to be
      // there before its button is asked for.
      await expect(page.locator(`a.article-entry[data-entry-id="${seed.A[0]}"]`)).toBeVisible()
      await showButton(page, 2).click()
      await expectCopies(page, seed.A.slice(1))
      expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])
      await close(page)
    }
    await expectNoMutations(mock)
  })

  for (const [id, readCopiesToo, title] of [
    ["NF-E01-DUP-6", true, "read-on-scroll reads what was scrolled past, and its copies"],
    ["NF-E01-DUP-14", false, "with the setting off, read-on-scroll never reads the hidden copies"],
  ]) {
    test(`${id}: ${title}`, async ({ openApp, mock }) => {
      const seed = await seedDuplicates(mock)
      await mock.inject(60, { age: 10 })
      const { page } = await openList(openApp, {
        settings: { markReadOnScroll: true, readCopiesToo },
      })
      const list = page.locator(
        ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper",
      )
      expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])
      await list.hover()
      for (let step = 0; step < 4; step += 1) {
        await page.mouse.wheel(0, 900)
      }
      await expect.poll(() => mock.readIds(), { timeout: 15_000 }).toContain(seed.B[0])
      const hiddenIds = [seed.A[1], seed.A[2], seed.B[1]]
      // With the setting off, long enough for a copy to have followed.
      await (readCopiesToo
        ? expect
            .poll(() => mock.readIds(), { timeout: 15_000 })
            .toEqual(expect.arrayContaining(hiddenIds))
        : page.waitForTimeout(400))
      const mutations = await mock.mutations()
      expect(mutations.every(({ status }) => status === "read")).toBe(true)
      const readIds = await mock.readIds()
      expect(readIds).toContain(seed.A[0])
      for (const hiddenId of hiddenIds) {
        expect(readIds.includes(hiddenId)).toBe(readCopiesToo)
      }
    })
  }

  test("NF-E01-DUP-7: pagination grows a group and keeps the sheet open", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    const { context, page } = await openApp({
      path: "",
      settings: { ...SETTINGS, pageSize: 2 },
    })
    let listRequests = 0
    let releasePageTwo
    const pageTwoGate = new Promise((resolve) => {
      releasePageTwo = resolve
    })
    await context.route(
      (url) => url.pathname === "/v1/entries",
      async (route) => {
        const { searchParams } = new URL(route.request().url())
        // Only pages of the list itself count; the auxiliary "new entries" probe has limit=1.
        if (route.request().method() === "GET" && searchParams.get("limit") === "2") {
          listRequests += 1
          if (listRequests === 2) {
            await pageTwoGate
          }
        }
        await route.continue()
      },
    )
    await page.goto("/all")

    // Page one holds A1 and A2 only: a group of two.
    await expect(showButton(page, 1).first()).toBeVisible()
    expect(await entryIds(page)).toEqual([seed.A[0]])
    await showButton(page, 1).first().click()
    await expectCopies(page, [seed.A[1]])
    releasePageTwo()
    await expectCopies(page, seed.A.slice(1))
    await close(page)
    await expect(showButton(page, 2)).toBeVisible()
    expect(await firstIds(page, 2)).toEqual([seed.A[0], seed.U])
    await expectNoMutations(mock)
  })

  test("NF-E01-DUP-8: refresh and repeated page entries neither mutate nor inflate groups", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    const { page } = await openList(openApp, { settings: { listTools: EVERY_LIST_TOOL } })
    await showButton(page, 2).click()
    await expectCopies(page, seed.A.slice(1))
    await close(page)
    await mock.inject(1, { title: TITLE_B, feed: 7, age: 0 })
    const { entries: fresh } = await mock.json(
      "/v1/entries?limit=1&order=published_at&direction=desc&status=unread",
    )
    const newest = fresh[0].id

    await page.getByRole("button", { name: "Refresh" }).first().click()
    // The refreshed group B now has a newer canonical entry; A keeps its versions.
    await expect(page.locator(`a.article-entry[data-entry-id="${newest}"]`)).toBeVisible()
    await expect(showButton(page, 2)).toHaveCount(2)
    expect(await firstIds(page, 3)).toEqual([newest, seed.A[0], seed.U])
    await showButton(page, 2).nth(1).click()
    await expectCopies(page, seed.A.slice(1))
    await close(page)
    await expectNoMutations(mock)

    // A server page that repeats entries must not show them twice or count them as duplicates.
    await mock.fault("entries", "dup")
    await page.reload()
    await expect(cards(page).first()).toBeVisible()
    const ids = await entryIds(page)
    expect(new Set(ids).size).toBe(ids.length)
    // Repeated copies of the first five entries must not turn "2 duplicates" into more.
    await expect(showButton(page, 2).first()).toBeVisible()
    await expect(showButton(page, 2)).toHaveCount(2)
    await showButton(page, 2).first().click()
    await expectCopies(page, seed.B)
    await close(page)
    await expectNoMutations(mock)
  })

  test("NF-E01-DUP-9: search and filters project their own results without mutations", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    const { page } = await openList(openApp)
    const openSearch = async () => {
      await page
        .getByRole("button", { name: /^Search(?::|$)/ })
        .first()
        .click()
      return page.getByLabel("Search story titles and text")
    }
    const input = await openSearch()
    await input.fill(TITLE_A)
    await input.press("Enter")
    await expect(showButton(page, 2)).toBeVisible()
    await expect.poll(() => entryIds(page)).toEqual([seed.A[0]])
    await showButton(page, 2).click()
    await expectCopies(page, seed.A.slice(1))
    await close(page)
    await expect.poll(() => entryIds(page)).toEqual([seed.A[0]])

    // Clearing the search restores the full projection.
    const again = await openSearch()
    await again.fill("")
    await again.press("Enter")
    await expect.poll(() => entryIds(page).then((ids) => ids.length)).toBeGreaterThan(3)
    await expectNoMutations(mock)
  })

  test("NF-E01-DUP-10: selection mode keeps grouping and marks the chosen entries with their copies", async ({
    openApp,
    mock,
  }) => {
    const seed = await seedDuplicates(mock)
    const { page } = await openList(openApp, { settings: { listTools: EVERY_LIST_TOOL } })
    expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])

    await page.getByRole("button", { name: "Select", exact: true }).click()
    const checkboxes = page.locator("input[data-bulk-entry-checkbox]")
    await expect(checkboxes.first()).toBeVisible()
    expect(await firstIds(page, 3)).toEqual([seed.A[0], seed.U, seed.B[0]])
    await expect(showButton(page, 2)).toHaveCount(0)
    await expectNoMutations(mock)
    await checkboxes.first().check()
    await page.getByRole("button", { name: "Mark as read", exact: true }).click()
    await expect.poll(() => mock.readIds()).toHaveLength(3)
    expect(await mock.mutations()).toEqual([
      { entryIds: [seed.A[0]], status: "read", outcome: "applied" },
      { entryIds: [seed.A[1], seed.A[2]], status: "read", outcome: "applied" },
    ])
  })

  test("NF-E01-DUP-11: starred and history never collapse; All does", async ({ openApp, mock }) => {
    await mock.inject(2, { title: "Starred twin", feed: 2, age: 1, starred: true })
    await mock.inject(2, { title: "History twin", feed: 3, age: 2, status: "read" })
    const all = await openApp({ path: "/all", settings: { ...SETTINGS, showStatus: "all" } })
    await expect(all.page.locator("a.article-entry[data-story-copies='1']").first()).toBeVisible()

    const starred = await openApp({ path: "/starred", settings: SETTINGS })
    await expect(cards(starred.page).first()).toBeVisible()
    await expect(starred.page.getByText("Starred twin")).toHaveCount(2)
    await expect(starred.page.locator("a.article-entry[data-story-copies]")).toHaveCount(0)

    const history = await openApp({ path: "/history", settings: SETTINGS })
    await expect(cards(history.page).first()).toBeVisible()
    await expect(history.page.getByText("History twin")).toHaveCount(2)
    await expect(history.page.locator("a.article-entry[data-story-copies]")).toHaveCount(0)
    expect(await mock.mutations()).toEqual([])
  })

  test("NF-E01-DUP-12: scoped Mark all is an explicit action over the whole feed, hidden duplicates included", async ({
    openApp,
    mock,
  }) => {
    await mock.inject(3, { title: "Feed twin", feed: 1, age: 1 })
    const { entries } = await mock.json("/v1/entries?limit=3&order=published_at&direction=desc")
    const twinIds = entries.map(({ id }) => id)
    const { page } = await openApp({
      path: "/feed/1",
      settings: { ...SETTINGS, articleListLayout: "card" },
    })
    await versions(page, twinIds[0])
    await expectCopies(page, twinIds.slice(1))
    await close(page)
    expect(await entryIds(page)).toEqual(expect.not.arrayContaining(twinIds.slice(1)))
    await expectNoMutations(mock)

    // Undo is the safety net, so Mark all runs on the first tap with no confirmation popover.
    await page.getByRole("button", { name: "Mark all as read", exact: true }).first().click()
    await expect(page.getByText("Mark all as read?")).toHaveCount(0)
    await expect(page.locator(".nf-undo-status:not(:empty)")).toBeVisible()
    await expect
      .poll(async () => {
        const readIds = await mock.readIds()
        return readIds.filter((id) => twinIds.includes(id)).length
      })
      .toBe(3)
  })

  test("NF-E01-DUP-13: unread counts stay server-true while the sheet opens and closes", async ({
    openApp,
    mock,
  }) => {
    await seedDuplicates(mock)
    const { page } = await openList(openApp, { settings: { showStatus: "unread" } })
    const { unread: unreadTotal } = await mock.state()
    const bodyHas = async (text) => {
      const visible = await page.locator("body").evaluate((body) => body.textContent)
      return visible.includes(text)
    }
    await expect.poll(() => bodyHas(String(unreadTotal))).toBe(true)
    await showButton(page, 2).click()
    expect(await bodyHas(String(unreadTotal))).toBe(true)
    await close(page)
    expect(await bodyHas(String(unreadTotal))).toBe(true)
    const after = await mock.state()
    expect(after.unread).toBe(unreadTotal)
    await expectNoMutations(mock)
  })

  test("NF-E01-HOME-1: Home renders with read-on-scroll enabled and sends nothing on load", async ({
    openApp,
    mock,
  }) => {
    const { page, errors } = await openApp({
      path: "/",
      settings: { ...SETTINGS, markReadOnScroll: true },
    })
    await expect(page.getByText("Highlights", { exact: true }).first()).toBeVisible()
    await expect(page.getByText("Something went wrong")).toHaveCount(0)
    expect(errors).toEqual([])
    await expectNoMutations(mock)
  })
})

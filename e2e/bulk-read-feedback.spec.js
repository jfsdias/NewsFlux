import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

const footerMarkAllButton = (page) =>
  page.getByRole("button", { name: "Mark all as read", exact: true })
// The category context menu of the sidebar is the desktop navigation.
const DESKTOP = { width: 1280, height: 800 }
// The list's button is always there: an offer is the usable one, none is the dim one.
const undoButton = (page) =>
  page.getByRole("button", { name: "Undo", exact: true, disabled: false })
const articleWord = (count) => (count === 1 ? "article" : "articles")

const acknowledgedReadIds = async (mock, fromMutationIndex = 0) => {
  const mutations = await mock.mutations()
  return mutations
    .slice(fromMutationIndex)
    .filter(({ status }) => status === "read")
    .flatMap(({ entryIds: ids }) => ids)
}

const failSecondReadBatch = async (page) => {
  const requests = []
  await page.route("**/v1/entries", async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue()
      return
    }

    requests.push(route.request().postDataJSON().entry_ids)
    if (requests.length === 2) {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error_message: "synthetic second batch failure" }),
      })
      return
    }
    await route.continue()
  })
  return requests
}

const feedCounterRequestCount = async (mock) => {
  const requests = await mock.requests()
  return requests.filter((request) => request.startsWith("GET /v1/feeds/counters")).length
}

const sortedNumericIds = (ids) => ids.toSorted((left, right) => left - right)

const expectAcknowledgedOnlyUndo = async ({ page, mock, batchRequests, expectedScope }) => {
  await expect.poll(() => batchRequests.length).toBe(2)
  const acknowledgedIds = batchRequests[0]
  const failedBatchIds = batchRequests[1]

  expect(acknowledgedIds).toHaveLength(1000)
  expect(new Set(acknowledgedIds).size).toBe(acknowledgedIds.length)
  expect(failedBatchIds.length).toBeGreaterThan(0)
  expect(acknowledgedIds.some((id) => failedBatchIds.includes(id))).toBe(false)

  await expect(
    page.getByText(
      `${acknowledgedIds.length} articles confirmed as read before Mark all as read stopped in ${expectedScope}`,
    ),
  ).toBeVisible()
  await expect(undoButton(page)).toBeVisible()
  await expect(page).toHaveURL(/\/(?:feed\/1|category\/1)$/)
  expect(sortedNumericIds(await mock.readIds())).toEqual(sortedNumericIds(acknowledgedIds))

  const mutationsBeforeUndo = await mock.mutations()
  expect(mutationsBeforeUndo).toHaveLength(1)
  expect(mutationsBeforeUndo[0].status).toBe("read")
  expect(sortedNumericIds(mutationsBeforeUndo[0].entryIds)).toEqual(
    sortedNumericIds(acknowledgedIds),
  )

  const countersBeforeUndo = await feedCounterRequestCount(mock)
  await undoButton(page).click()
  await expect.poll(() => mock.readIds()).toEqual([])
  await expect.poll(() => mock.mutations()).toHaveLength(2)
  const mutationsAfterUndo = await mock.mutations()
  expect(mutationsAfterUndo[1].status).toBe("unread")
  expect(sortedNumericIds(mutationsAfterUndo[1].entryIds)).toEqual(
    sortedNumericIds(acknowledgedIds),
  )
  await expect.poll(async () => feedCounterRequestCount(mock)).toBeGreaterThan(countersBeforeUndo)
  await expect(page).toHaveURL(/\/(?:feed\/1|category\/1)$/)
}

// The rail's check button on wider windows; the list's More menu on phones.
const chooseMarkAll = async (page) => {
  if (await page.locator(".list-control-rail").count()) {
    await footerMarkAllButton(page).first().click()
    return
  }
  await page.getByRole("button", { name: "More list options" }).click()
  await page.getByRole("menuitem", { name: "Mark all as read" }).click()
}

// Undo is the safety net, so Mark all runs on the first tap: no confirmation popover by default.
const confirmFooterMarkAll = async (page) => {
  await chooseMarkAll(page)
  await expect(page.getByText("Mark all as read?")).toHaveCount(0)
  // A success offer is announced through role="status" in the list's own chrome (the slot's
  // status element is only non-empty while a notice is pending); a failure keeps its Arco notice.
  await expect(
    page.locator(".nf-undo-status:not(:empty)").or(page.getByRole("alert")),
  ).toBeVisible()
}

test("BULK-01C-1: Footer Mark All reports confirmed count and feed scope with usable Undo", async ({
  openApp,
  mock,
}) => {
  for (const viewport of [
    { height: 844, width: 390 },
    { height: 1104, width: 884 },
  ]) {
    const { page } = await openApp({
      path: "/feed/1",
      ...viewport,
      settings: { articleListLayout: "card", showStatus: "all" },
    })
    await expect(cards(page).first()).toBeVisible()
    const mutationsBefore = await mock.mutations()
    const mutationStart = mutationsBefore.length
    await confirmFooterMarkAll(page)

    await expect.poll(() => acknowledgedReadIds(mock, mutationStart)).not.toEqual([])
    const acknowledgedIds = await acknowledgedReadIds(mock, mutationStart)
    expect(acknowledgedIds.length).toBeGreaterThan(0)
    await expect(
      page.getByText(
        `${acknowledgedIds.length} ${articleWord(acknowledgedIds.length)} marked as read in Alfa Tech (Source)`,
      ),
    ).toBeVisible()
    await expect(page).toHaveURL(/\/feed\/1$/)
    await expect(undoButton(page)).toBeVisible()

    // The offer lives in the list's own chrome (role="status"), never over a story.
    await expect(page.locator(".nf-undo-status:not(:empty)")).toContainText(
      "marked as read in Alfa Tech (Source)",
    )
    const undoBox = await undoButton(page).boundingBox()
    expect(undoBox).not.toBeNull()
    expect(undoBox.x).toBeGreaterThanOrEqual(0)
    expect(undoBox.y).toBeGreaterThanOrEqual(0)
    expect(undoBox.x + undoBox.width).toBeLessThanOrEqual(viewport.width + 1)
    expect(undoBox.y + undoBox.height).toBeLessThanOrEqual(viewport.height + 1)
    expect(undoBox.height).toBeGreaterThanOrEqual(44 - 1)

    await undoButton(page).click()
    await expect.poll(() => mock.readIds()).not.toContain(acknowledgedIds[0])
    await expect(page).toHaveURL(/\/feed\/1$/)
  }
})

const intersects = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const boxesOf = async (page, selector) =>
  page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect()
      return { height: box.height, width: box.width, x: box.x, y: box.y }
    }),
  )

const sameBoxes = (before, after) => JSON.stringify(before) === JSON.stringify(after)

test("BULK-01C-9: the Undo offer has a fixed place in the chrome and never lies over a story", async ({
  openApp,
  mock,
}) => {
  // The five devices, touch. Wide ones (Fold open, Duo open) have the rail; phones the header.
  const devices = [
    { height: 912, width: 420 },
    { height: 678, width: 466 },
    { height: 751, width: 475 },
    { height: 933, width: 704 },
    { height: 669, width: 951 },
  ]
  for (const viewport of devices) {
    const { page } = await openApp({
      path: "/feed/1",
      ...viewport,
      touch: true,
      // Dense rows, whose first title sits near the top: the case the banner could cover. Editorial
      // is the default since the prominence work, so the layout is pinned here.
      settings: { articleListLayout: "column", articleListLayoutChosen: true, showStatus: "all" },
    })
    await expect(cards(page).first()).toBeVisible()
    const isRail = viewport.width >= 600
    const railSelector = ".list-control-rail button:not(.nf-undo-slot)"
    const headerSelector = isRail ? railSelector : ".search-and-sort-bar button:not(.nf-undo-slot)"
    // The date button arrives in its own chunk: measured while it is being swapped in, it has no box.
    let before = []
    await expect(async () => {
      before = await boxesOf(page, headerSelector)
      expect(before.every(({ height }) => height > 0)).toBe(true)
    }).toPass()
    await confirmFooterMarkAll(page)
    await expect(undoButton(page)).toBeVisible()

    const undoBox = await undoButton(page).boundingBox()
    expect(undoBox).not.toBeNull()
    // Intersects no story row and no other button.
    const rows = await boxesOf(page, "[data-entry-id]")
    for (const row of rows) {
      expect(intersects(undoBox, row), JSON.stringify({ viewport, row, undoBox })).toBe(false)
    }
    const buttons = await boxesOf(page, "button")
    for (const box of buttons) {
      if (box.x === undoBox.x && box.y === undoBox.y && box.width === undoBox.width) {
        continue
      }
      expect(intersects(undoBox, box), JSON.stringify({ viewport, box, undoBox })).toBe(false)
    }
    // The chrome's own buttons are pixel-identical before and after the offer.
    const after = await boxesOf(page, headerSelector)
    expect(sameBoxes(before, after), JSON.stringify({ viewport })).toBe(true)
    expect(undoBox.height).toBeGreaterThanOrEqual(44 - 1)

    // Undo still restores the synthetic unread state so the next device has entries to mark.
    await undoButton(page).click()
    await expect.poll(() => mock.readIds()).toEqual([])
  }

  // Scrolled phone: the header is folded by scrolling; the pending offer unfolds it while it
  // lasts and the first visible row keeps its top (nothing jumps).
  {
    const viewport = { height: 912, width: 420 }
    const { page } = await openApp({
      path: "/feed/1",
      ...viewport,
      touch: true,
      settings: { articleListLayout: "column", articleListLayoutChosen: true, showStatus: "all" },
    })
    await expect(cards(page).first()).toBeVisible()
    const scroller = page.locator(".entry-list").first()
    await scroller.evaluate((element) => element.scrollTo({ top: 420 }))
    await expect(page.locator(".list-header-collapsed")).toHaveCount(1)
    // The first visible row, by entry id: its top must not change (the virtual list may render a
    // wider window, so the first DOM row is not a stable handle).
    const firstRow = () =>
      page
        .locator("[data-entry-id]")
        .first()
        .evaluate((element) => ({
          id: element.dataset.entryId,
          top: element.getBoundingClientRect().top,
        }))
    const rowBefore = await firstRow()
    await chooseMarkAll(page)
    await expect(undoButton(page)).toBeVisible()
    // reveal: the folded header is unfolded while the notice is pending.
    await expect(page.locator(".list-header-collapsed")).toHaveCount(0)
    const rowTop = (id) =>
      page
        .locator(`[data-entry-id="${id}"]`)
        .evaluate((element) => element.getBoundingClientRect().top)
    await expect.poll(async () => (await rowTop(rowBefore.id)) === rowBefore.top).toBe(true)
    await undoButton(page).click()
    await expect.poll(() => mock.readIds()).toEqual([])
  }

  // Mark all with jump to the next source: the pending offer follows to the new list's slot for
  // the remaining time, still over no story, and still restores.
  {
    const { page } = await openApp({
      path: "/feed/1",
      height: 669,
      width: 951,
      touch: true,
      settings: {
        articleListLayout: "column",
        articleListLayoutChosen: true,
        showStatus: "unread",
        markAllReadJumpToNext: true,
      },
    })
    await expect(cards(page).first()).toBeVisible()
    const urlBefore = page.url()
    await confirmFooterMarkAll(page)
    await expect(page).not.toHaveURL(urlBefore)
    await expect(undoButton(page)).toBeVisible()
    const undoBox = await undoButton(page).boundingBox()
    const rows = await boxesOf(page, "[data-entry-id]")
    for (const row of rows) {
      expect(intersects(undoBox, row), JSON.stringify({ row, undoBox })).toBe(false)
    }
    await undoButton(page).click()
    await expect.poll(() => mock.readIds()).toEqual([])
  }
})

test("BULK-01C-2: Sidebar category Mark All reports its confirmed count and supports Undo", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/category/1",
    ...DESKTOP,
    settings: { articleListLayout: "card", showStatus: "all" },
  })
  const category = page.locator("#category-link-1")
  await expect(category).toBeVisible()
  await category.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Mark all as read" }).click()
  await expect(page.getByText("Mark all as read?")).toHaveCount(0)

  await expect(page.locator(".nf-undo-status:not(:empty)")).toBeVisible()
  await expect.poll(() => acknowledgedReadIds(mock)).not.toEqual([])
  const acknowledgedIds = await acknowledgedReadIds(mock)
  expect(acknowledgedIds.length).toBeGreaterThan(0)
  await expect(
    page.getByText(
      `${acknowledgedIds.length} ${articleWord(acknowledgedIds.length)} marked as read in Tecnologia (Category)`,
    ),
  ).toBeVisible()
  await undoButton(page).click()
  await expect.poll(() => mock.readIds()).not.toContain(acknowledgedIds[0])

  // With an article over the list, the list's own place for Undo is out of reach: the offer uses
  // the notice at the bottom instead, once.
  await cards(page).first().click()
  await expect(page.locator(".entry-col[inert]")).toHaveCount(1)
  await category.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Mark all as read" }).click()
  const snackbarUndo = page.locator(".nf-snackbar").getByRole("button", { name: "Undo" })
  await expect(snackbarUndo).toBeVisible()
  await expect(page.locator(".nf-undo-slot")).toHaveAttribute("aria-disabled", "true")
  await expect(page.locator(".nf-undo-status:not(:empty)")).toHaveCount(0)
  await snackbarUndo.click()
  await expect(page.locator(".nf-snackbar")).toHaveCount(0)

  // The Sources page has no stories to cover and no place of its own: same notice, same Undo.
  const { page: sources } = await openApp({
    path: "/sources",
    width: 420,
    height: 912,
    touch: true,
  })
  const readCount = async () => {
    const ids = await mock.readIds()
    return ids.length
  }
  const readBefore = await readCount()
  await sources
    .getByRole("button", { name: /^Actions for / })
    .first()
    .click()
  await sources.getByRole("menuitem", { name: "Mark all as read" }).click()
  await expect.poll(readCount).toBeGreaterThan(readBefore)
  await sources.locator(".nf-snackbar").getByRole("button", { name: "Undo" }).click()
  await expect.poll(readCount).toBe(readBefore)
})

test("BULK-01C-7: Footer Mark All partial failure undoes only the acknowledged batch", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/feed/1",
    settings: { articleListLayout: "card", showStatus: "unread", markAllReadJumpToNext: true },
  })
  await mock.inject(1001)
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  const countersBeforeAction = await feedCounterRequestCount(mock)
  const batchRequests = await failSecondReadBatch(page)

  await confirmFooterMarkAll(page)
  await expectAcknowledgedOnlyUndo({
    page,
    mock,
    batchRequests,
    expectedScope: "Alfa Tech (Source)",
  })
  await expect
    .poll(async () => feedCounterRequestCount(mock))
    .toBeGreaterThan(countersBeforeAction + 1)
})

test("BULK-01C-8: Sidebar category partial failure undoes only the acknowledged batch", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/category/1",
    ...DESKTOP,
    settings: { articleListLayout: "card", showStatus: "all" },
  })
  await mock.inject(1001)
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  const countersBeforeAction = await feedCounterRequestCount(mock)
  const batchRequests = await failSecondReadBatch(page)

  const category = page.locator("#category-link-1")
  await expect(category).toBeVisible()
  await category.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Mark all as read" }).click()
  await expect(page.getByText("Mark all as read?")).toHaveCount(0)

  await expectAcknowledgedOnlyUndo({
    page,
    mock,
    batchRequests,
    expectedScope: "Tecnologia (Category)",
  })
  await expect
    .poll(async () => feedCounterRequestCount(mock))
    .toBeGreaterThan(countersBeforeAction + 1)
})

test("BULK-01C-3: selected read reports the selected count and category scope", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/category/1",
    settings: { articleListLayout: "card", listTools: EVERY_LIST_TOOL, showStatus: "all" },
  })
  await expect(cards(page).first()).toBeVisible()
  const renderedIds = await entryIds(page)
  const selectedIds = renderedIds.slice(0, 2)
  await page.getByRole("button", { name: "Select", exact: true }).click()
  const checkboxes = page.locator("input[data-bulk-entry-checkbox]")
  await checkboxes.nth(0).check()
  await checkboxes.nth(1).check()
  await page.getByRole("button", { name: "Mark as read", exact: true }).click()

  await expect(
    page.getByText("2 selected articles marked as read in Tecnologia (Category)"),
  ).toBeVisible()
  await expect.poll(() => mock.readIds()).toEqual(expect.arrayContaining(selectedIds))
  await undoButton(page).click()
  await expect.poll(() => mock.readIds()).not.toContain(selectedIds[0])
})

test("BULK-01C-4: relative read reports direction, confirmed count, and current scope", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/all",
    settings: { articleListLayout: "card", showStatus: "all" },
  })
  const card = cards(page).first()
  const anchorId = Number(await card.getAttribute("data-entry-id"))
  // The tile's actions button shows on hover or focus; it is named after the story.
  await card.focus()
  await page
    .getByRole("button", { name: /^More actions for / })
    .first()
    .click()
  await page.getByRole("menuitem", { name: "Mark articles below as read" }).click()

  await expect(page.locator(".nf-undo-status:not(:empty)")).toBeVisible()
  await expect.poll(() => acknowledgedReadIds(mock)).not.toEqual([])
  const acknowledgedIds = await acknowledgedReadIds(mock)
  expect(acknowledgedIds.length).toBeGreaterThan(0)
  expect(acknowledgedIds).not.toContain(anchorId)
  await expect(
    page.getByText(
      `Marked ${acknowledgedIds.length} ${articleWord(acknowledgedIds.length)} below as read in All articles`,
    ),
  ).toBeVisible()
  await undoButton(page).click()
  await expect.poll(() => mock.readIds()).not.toContain(acknowledgedIds[0])
})

test("BULK-01C-5: full Footer Mark All failure shows scoped error without success or Undo", async ({
  openApp,
  mock,
}) => {
  await mock.fault("status-mutation", "500")
  const { page } = await openApp({
    path: "/feed/1",
    settings: { articleListLayout: "card", showStatus: "all" },
  })
  await expect(cards(page).first()).toBeVisible()
  await confirmFooterMarkAll(page)

  await expect(
    page.getByText("Could not mark articles as read in Alfa Tech (Source)"),
  ).toBeVisible()
  await expect(page.getByText(/marked as read in Alfa Tech \(Source\)/)).toBeHidden()
  await expect(undoButton(page)).toHaveCount(0)
  expect(await mock.readIds()).toEqual([])
  await expect(page).toHaveURL(/\/feed\/1$/)
})

test("BULK-01C-6: mark older read includes the category scope in feedback", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/category/1",
    settings: { articleListLayout: "card", listTools: EVERY_LIST_TOOL, showStatus: "all" },
  })
  await expect(cards(page).first()).toBeVisible()
  await page.getByRole("button", { name: "Mark older articles as read" }).click()
  await page.getByRole("menuitem", { name: "Older than 1 day" }).click()
  await expect(page.getByRole("dialog", { name: "Older than 1 day" })).toBeVisible()
  await page.getByRole("button", { name: "OK", exact: true }).click()

  await expect(page.locator(".nf-undo-status:not(:empty)")).toBeVisible()
  await expect.poll(() => acknowledgedReadIds(mock)).not.toEqual([])
  const acknowledgedIds = await acknowledgedReadIds(mock)
  expect(acknowledgedIds.length).toBeGreaterThan(0)
  await expect(
    page.getByText(
      `${acknowledgedIds.length} older ${articleWord(acknowledgedIds.length)} marked as read in Tecnologia (Category)`,
    ),
  ).toBeVisible()
  await undoButton(page).click()
  await expect.poll(() => mock.readIds()).not.toContain(acknowledgedIds[0])
})

test("BULK-01C-10: the confirmation stays available as a setting and Undo still follows", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/feed/1",
    width: 884,
    height: 1104,
    settings: { articleListLayout: "card", showStatus: "all", skipMarkAllReadConfirmation: false },
  })
  await expect(cards(page).first()).toBeVisible()
  await chooseMarkAll(page)
  await expect(page.getByText("Mark all as read?")).toBeVisible()
  await page.locator(".arco-popconfirm-btn .arco-btn-primary").click()
  await expect(page.locator(".nf-undo-status:not(:empty)")).toBeVisible()
  await expect.poll(() => acknowledgedReadIds(mock)).not.toEqual([])
  await undoButton(page).click()
  await expect.poll(() => mock.readIds()).toEqual([])
})

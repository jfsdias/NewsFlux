import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

const footerMarkAllButton = (page) =>
  page.getByRole("button", { name: "Mark all as read", exact: true })
// The category context menu of the sidebar is the desktop navigation.
const DESKTOP = { width: 1280, height: 800 }
const undoButton = (page) => page.getByRole("button", { name: "Undo", exact: true })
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
  await expect(page.getByRole("alert")).toBeVisible()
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

    const notice = page
      .locator(".arco-notification")
      .filter({ hasText: /marked as read in Alfa Tech \(Source\)/ })
    await expect
      .poll(async () => {
        const currentBounds = await notice.boundingBox()
        return currentBounds !== null && currentBounds.x + currentBounds.width <= viewport.width + 1
      })
      .toBe(true)
    const bounds = await notice.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.y).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1)
    const noticeOverflow = await notice.evaluate(
      (element) => element.scrollWidth > element.clientWidth + 1,
    )
    expect(noticeOverflow).toBe(false)

    await undoButton(page).click()
    await expect.poll(() => mock.readIds()).not.toContain(acknowledgedIds[0])
    await expect(page).toHaveURL(/\/feed\/1$/)
  }
})

test("BULK-01C-9: the Undo banner sits above the bottom bar and never covers the first row title", async ({
  openApp,
  mock,
}) => {
  for (const viewport of [
    { height: 844, width: 390 },
    { height: 678, width: 466 },
  ]) {
    const { page } = await openApp({
      path: "/feed/1",
      ...viewport,
      // Dense rows, whose first title sits near the top: the case the banner could cover. Editorial
      // is the default since the prominence work, so the layout is pinned here.
      settings: { articleListLayout: "column", articleListLayoutChosen: true, showStatus: "all" },
    })
    await expect(cards(page).first()).toBeVisible()
    await confirmFooterMarkAll(page)
    await expect(undoButton(page)).toBeVisible()

    const notice = page.locator(".arco-notification").filter({ has: undoButton(page) })
    // The slide-in animation settles above the bottom bar before the boxes are compared.
    await expect
      .poll(async () => {
        const box = await notice.boundingBox()
        const footer = await page.locator(".compact-nav-items").boundingBox()
        return (
          box !== null &&
          footer !== null &&
          box.y + box.height <= footer.y + 1 &&
          box.x + box.width <= viewport.width + 1
        )
      })
      .toBe(true)
    const noticeBox = await notice.boundingBox()
    const titleBox = await page.locator(".article-entry-title").first().boundingBox()
    expect(noticeBox).not.toBeNull()
    expect(titleBox).not.toBeNull()

    const intersects =
      noticeBox.x < titleBox.x + titleBox.width &&
      titleBox.x < noticeBox.x + noticeBox.width &&
      noticeBox.y < titleBox.y + titleBox.height &&
      titleBox.y < noticeBox.y + noticeBox.height
    expect(intersects, JSON.stringify({ viewport, noticeBox, titleBox })).toBe(false)
    // Thumb zone: the banner ends above the bottom navigation.
    const footerBox = await page.locator(".compact-nav-items").boundingBox()
    expect(footerBox).not.toBeNull()
    expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(footerBox.y + 1)
    expect(noticeBox.x + noticeBox.width).toBeLessThanOrEqual(viewport.width + 1)
    const undoBox = await undoButton(page).boundingBox()
    expect(undoBox.height).toBeGreaterThanOrEqual(44 - 1)
    // Undo restores the synthetic unread state so the next viewport has entries to mark.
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

  await expect(page.getByRole("alert")).toBeVisible()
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
    settings: { articleListLayout: "card", showStatus: "all" },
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

  await expect(page.getByRole("alert")).toBeVisible()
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
    settings: { articleListLayout: "card", showStatus: "all" },
  })
  await expect(cards(page).first()).toBeVisible()
  await page.getByRole("button", { name: "Mark older articles as read" }).click()
  await page.getByRole("menuitem", { name: "Older than 1 day" }).click()
  await expect(page.getByRole("dialog", { name: "Older than 1 day" })).toBeVisible()
  await page.getByRole("button", { name: "OK", exact: true }).click()

  await expect(page.getByRole("alert")).toBeVisible()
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
  await expect(page.getByRole("alert")).toBeVisible()
  await expect.poll(() => acknowledgedReadIds(mock)).not.toEqual([])
  await undoButton(page).click()
  await expect.poll(() => mock.readIds()).toEqual([])
})

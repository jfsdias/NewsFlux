import { expect, test } from "./support/fixtures.js"
import { position } from "./support/list-place.js"

// This scenario asserts the exact on-screen geometry of the /all list (which card is the anchor
// across viewport resizes), so feed triage stays off here: its repeated-groups projection would
// legitimately collapse rows and change the geometry under test. Feed triage has its own spec
// (e2e/feed-triage.spec.js). See the PR body.
const SETTINGS = {
  feedTriage: false,
  markReadBy: "manually",
  markReadOnScroll: false,
  showStatus: "all",
}

// The first story whose headline is whole below the pinned bar, and whether it still is.
const firstWhole = async (page) => {
  const { first } = await position(page)
  return first?.id
}
const isWhole = async (page, id) => {
  const { visible } = await position(page)
  return visible.some((headline) => headline.id === id)
}

test("NF-E03-2: list resume remains scoped and does not mark entries read", async ({
  openApp,
  mock,
}) => {
  await mock.inject(60)
  const { page } = await openApp({
    path: "/all",
    settings: { ...SETTINGS, markReadOnScroll: true },
  })
  const list = page.locator(
    ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper",
  )
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("settings")).markReadOnScroll),
  ).toBe(true)
  await expect(page.locator("[data-entry-id]").first()).toBeVisible()
  await list.hover()
  await page.mouse.wheel(0, 800)
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("reading-continuity-v1") || "{}").records?.length || 0,
      ),
    )
    .toBeGreaterThan(0)
  await page.reload()
  const resume = page.getByRole("button", { name: "Resume list position" })
  await expect(resume).toBeVisible()
  const before = await mock.mutations()
  await resume.click()
  await expect(resume).toBeHidden()
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(100)
  await page.waitForTimeout(300)
  expect(await mock.mutations()).toEqual(before)
  // Natural scrolling after the programmatic restoration must still mark entries read.
  await list.hover()
  await page.mouse.wheel(0, 800)
  await page.mouse.wheel(0, 800)
  await expect
    .poll(async () => {
      const mutations = await mock.mutations()
      return mutations.length
    })
    .toBeGreaterThan(before.length)
  await page.goto("/starred")
  await expect(page.getByRole("button", { name: "Resume list position" })).toHaveCount(0)

  // Opening and closing a foldable must retain the first whole headline, without read writes.
  const fold = await openApp({
    path: "/all",
    width: 390,
    height: 844,
    touch: true,
    settings: { ...SETTINGS, articleListLayout: "card" },
  })
  const foldList = fold.page.locator(
    ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper",
  )
  await expect(fold.page.locator("[data-entry-id]").first()).toBeVisible()
  await foldList.hover()
  await fold.page.mouse.wheel(0, 1400)
  await expect.poll(() => foldList.evaluate((node) => node.scrollTop)).toBeGreaterThan(500)
  await fold.page.waitForTimeout(800)
  const firstVisibleId = await firstWhole(fold.page)
  expect(firstVisibleId).toBeTruthy()
  const beforeResize = await mock.mutations()
  for (const viewport of [
    { width: 884, height: 1104 },
    { width: 390, height: 844 },
  ]) {
    await fold.page.setViewportSize(viewport)
    await fold.page.waitForTimeout(1000)
    expect(await isWhole(fold.page, firstVisibleId)).toBe(true)
  }
  expect(await mock.mutations()).toEqual(beforeResize)
  expect(fold.errors).toEqual([])

  // Exercise deeper positions with both compact text and media cards, in both directions.
  await mock.inject(140, { title: "Synthetic headline for a long article ".repeat(8) })
  for (const { width, image } of [
    { width: 390, image: false },
    { width: 884, image: true },
  ]) {
    const height = width === 390 ? 844 : 1104
    const shaped = await openApp({
      path: null,
      width,
      height,
      touch: true,
      settings: { ...SETTINGS, articleListLayout: "card" },
    })
    if (image) {
      await shaped.page.route("**/v1/entries?*", async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        for (const entry of body.entries) {
          entry.content =
            '<img src="http://127.0.0.1:8081/img/1.svg?w=1200&h=675" width="1200" height="675"><p>synthetic</p>'
        }
        await route.fulfill({ response, json: body })
      })
    }
    await shaped.page.goto("/all")
    const shapedList = shaped.page.locator(
      ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper",
    )
    await expect(shaped.page.locator("[data-entry-id]").first()).toBeVisible()
    await shapedList.hover()
    await shaped.page.mouse.wheel(0, 5000)
    await expect.poll(() => shapedList.evaluate((node) => node.scrollTop)).toBeGreaterThan(1000)
    await shaped.page.waitForTimeout(1200)
    const visibleId = await firstWhole(shaped.page)
    expect(visibleId).toBeTruthy()
    const mutationsBefore = await mock.mutations()
    for (const viewport of [
      { width: width === 390 ? 884 : 390, height: width === 390 ? 1104 : 844 },
      { width, height },
    ]) {
      await shaped.page.setViewportSize(viewport)
      await shaped.page.waitForTimeout(1200)
      expect(await isWhole(shaped.page, visibleId)).toBe(true)
    }
    expect(await mock.mutations()).toEqual(mutationsBefore)
    expect(shaped.errors).toEqual([])
  }
})

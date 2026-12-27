import process from "node:process"

import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * SAME-READ — reading a story once reads it in every source, and what brings it back brings back its
 * copies. Story 504 is of source 21; the index says that 508 (source 25) and 510 (source 27) ran it.
 */
const RANKING_BUILD = process.env.VITE_STORY_CANDIDATE_RANKING === "1"
const [STORY, ...COPIES] = [504, 508, 510]
const TITLE = "Rooftop gardens cool a narrow street by two degrees"

const link = (id, feedId) => ({
  id,
  feed_id: feedId,
  published_at: new Date(Date.now() - 3_600_000).toISOString(),
  title: TITLE,
  score: 8,
  cosine: 0.95,
  near: 0,
})

const openSource = async ({ mock, openApp }, { settings, ...options } = {}) => {
  await mock.dataset("lists")
  await mock.sameStory({
    mode: "ok",
    data: {
      stories: { [STORY]: { title: TITLE, near: 0, others: [link(508, 25), link(510, 27)] } },
    },
  })
  const app = await openApp({
    path: "/feed/21",
    width: 420,
    height: 912,
    touch: true,
    settings: { feedTriage: false, removeDuplicates: "url", showStatus: "all", ...settings },
    ...options,
  })
  await expect(cards(app.page).first()).toBeVisible()
  if (RANKING_BUILD) {
    await expect(
      app.page.getByRole("button", { name: /^(?:Also in 2 sources|Também em 2 fontes) —/ }),
    ).toBeAttached()
  }
  return app
}

const card = (page, id) => page.locator(`a.article-entry[data-entry-id="${id}"]`)
const together = RANKING_BUILD ? [STORY, ...COPIES] : [STORY]
const expectRead = (mock, before, ids) =>
  expect
    .poll(async () => {
      const read = await mock.readIds()
      return read.filter((id) => !before.includes(id)).toSorted((a, b) => a - b)
    })
    .toEqual(ids)

// The sidebar's folders of the three sources say what the server counts.
const expectFolders = (page, mock, feeds) =>
  expect(async () => {
    const { unreads } = await mock.json("/v1/feeds/counters")
    for (const source of [21, 25, 27]) {
      const folder = feeds.find(({ id }) => id === source).category.id
      const total = feeds
        .filter(({ category }) => category.id === folder)
        .reduce((sum, { id }) => sum + (unreads[id] ?? 0), 0)
      const count = page.locator(`#category-link-${folder} .unread-count`)
      await (total > 0
        ? expect(count).toHaveText(String(total), { timeout: 500 })
        : expect(count).toHaveCount(0, { timeout: 500 }))
    }
  }).toPass()

test("SAME-READ-1: opening a story reads its copies in the other sources, and marking it unread returns them", async ({
  openApp,
  mock,
}) => {
  const { context, page, errors } = await openSource({ mock, openApp })
  const before = await mock.readIds()
  await card(page, STORY).tap()
  await expect(page).toHaveURL(/\/feed\/21\/entry\/504$/)
  await expectRead(mock, before, together)

  await page.getByRole("button", { name: "Mark as unread", exact: true }).tap()
  await expectRead(mock, before, [])

  // The copy's own source: unread again, and read once the story is.
  await page.getByRole("button", { name: "Mark as read", exact: true }).tap()
  await expectRead(mock, before, together)
  await page.goto("/feed/25")
  await expect(card(page, 508)).toBeVisible()
  await expect(card(page, 508)).toHaveAccessibleName(RANKING_BUILD ? /(?<!, unread)$/ : /, unread$/)
  expect(errors).toEqual([])
  await context.close()
})

test("SAME-READ-2: the counters of every source follow, and stars stay", async ({
  openApp,
  mock,
}) => {
  const { context, page, errors } = await openSource(
    { mock, openApp },
    { width: 1280, height: 800, touch: false, settings: { markReadBy: "manually" } },
  )
  const before = await mock.readIds()
  const { starred } = await mock.state()
  const feeds = await mock.json("/v1/feeds")
  const unreadOf = async (id) => {
    const { unreads } = await mock.json("/v1/feeds/counters")
    return unreads[id] ?? 0
  }
  await expectFolders(page, mock, feeds)
  const first = await Promise.all([21, 25, 27].map((id) => unreadOf(id)))

  await card(page, STORY).dispatchEvent("contextmenu", { button: 2 })
  await page.getByText("Mark as read", { exact: true }).click()
  await expectRead(mock, before, together)
  const left = await Promise.all([21, 25, 27].map((id) => unreadOf(id)))
  expect(left).toEqual(first.map((count, index) => count - (RANKING_BUILD || index === 0 ? 1 : 0)))
  await expectFolders(page, mock, feeds)
  const after = await mock.state()
  expect(after.starred).toEqual(starred)
  expect(errors).toEqual([])
  await context.close()
})

test("SAME-READ-3: turned off, a story is read alone and its sheet says nothing of reading together", async ({
  openApp,
  mock,
}) => {
  for (const readCopiesToo of [false, true]) {
    const { context, page, errors } = await openSource(
      { mock, openApp },
      { settings: { markReadBy: "manually", readCopiesToo } },
    )
    const before = await mock.readIds()
    if (RANKING_BUILD) {
      const note = page.getByText("Reading one marks them all as read.", { exact: true })
      await page.getByRole("button", { name: /^Also in 2 sources —/ }).tap()
      await expect(page.locator(".story-copy")).toHaveCount(2)
      await expect(note).toHaveCount(readCopiesToo ? 1 : 0)
      if (process.env.SAME_STORY_READ_SHOTS && readCopiesToo) {
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${process.env.SAME_STORY_READ_SHOTS}/420-sheet-note.png` })
      }
      await page.locator(".list-sheet-wrap .accessible-modal-close-button").tap()
      await expect(page.locator(".story-copy")).toHaveCount(0)
    }
    await card(page, STORY).dispatchEvent("contextmenu", { button: 2 })
    await page.getByText("Mark as read", { exact: true }).click()
    await expectRead(mock, before, readCopiesToo ? together : [STORY])
    await page.waitForTimeout(300)
    await expectRead(mock, before, readCopiesToo ? together : [STORY])
    expect(errors).toEqual([])
    await context.close()
  }
})

test("SAME-READ-4: marking a whole source says how many copies went along, and its Undo returns them", async ({
  openApp,
  mock,
}) => {
  for (const view of [
    { width: 1280, height: 800, touch: false },
    { width: 420, height: 912, touch: true, language: "pt-BR" },
  ]) {
    const { language = "en-US", ...options } = view
    const isPhone = options.width < 768
    const { context, page, errors } = await openSource(
      { mock, openApp },
      { ...options, settings: { language, markReadBy: "manually" } },
    )
    const before = await mock.readIds()
    const feeds = await mock.json("/v1/feeds")
    const inSource = await cards(page).evaluateAll((elements) =>
      elements.map((element) => Number(element.dataset.entryId)),
    )
    const marked = inSource.filter((id) => !before.includes(id))
    if (isPhone) {
      await page.getByRole("button", { name: "Mais opções da lista" }).click()
      await page.getByRole("menuitem", { name: "Marcar todos como lidos" }).click()
    } else {
      await page
        .getByRole("button", { name: "Mark all as read", exact: true })
        .and(page.locator(":visible"))
        .first()
        .click()
    }
    const both = [...marked, ...(RANKING_BUILD ? COPIES : [])].toSorted((a, b) => a - b)
    await expectRead(mock, before, both)
    const notice = page.getByText(
      isPhone ? "2 cópias também lidas em outras fontes" : "2 copies also read in other sources",
      { exact: true },
    )
    await expect(notice).toHaveCount(RANKING_BUILD ? 1 : 0)
    if (process.env.SAME_STORY_READ_SHOTS && RANKING_BUILD) {
      await page.waitForTimeout(400)
      await page.screenshot({
        path: `${process.env.SAME_STORY_READ_SHOTS}/${options.width}-mark-all.png`,
      })
    }
    if (!isPhone) {
      await expectFolders(page, mock, feeds)
    }
    await page
      .getByRole("button", { name: isPhone ? "Desfazer" : "Undo", exact: true })
      .and(page.locator(":visible"))
      .first()
      .click()
    await expectRead(mock, before, [])
    if (!isPhone) {
      await expectFolders(page, mock, feeds)
    }
    expect(errors).toEqual([])
    await context.close()
  }
})

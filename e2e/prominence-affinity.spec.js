import process from "node:process"

import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/**
 * PROMINENCE-AFF-1..4 — phase 2b: the story ranker's title-embedding affinity reinforces the
 * phase-1 affinity (POST /api/story-candidates/v1/affinity, same flag as phase 2a's
 * near-duplicates). affinity = max(phase-1, server), so the server can only raise it.
 *
 * The scenario crafts feed 1's list: Y (8002) is the newest entry, X (8001) is second-newest, a
 * starred entry S (8010) feeds the starred history, and a read-to-end title is seeded in the
 * local reading-history store (only sent while "learn from reading" is on). All entries have the
 * same body length, so on the first seal — before any server response — Y leads its block on
 * phase-1 values alone (freshness). The affinity response arrives after the first page is sealed
 * (the sealed page never re-lays out), so the scenarios re-seal the list with an in-app navigation
 * (to /history and back: /history is a routeKind the prominence hook excludes, so the detour adds
 * no stars to the session and the affinity cache key is unchanged) and assert the lead.
 *
 * Build convention (same as prominence-server.spec.js): every scenario passes in BOTH builds. In
 * the unflagged build the endpoint is not wired: zero affinity requests and the phase-1 layout.
 */

const RANKING_BUILD = process.env.VITE_STORY_CANDIDATE_RANKING === "1"

const X_ID = 8001
const Y_ID = 8002
const STAR_ID = 8010

const READ_TITLE = "affread harbour ferry timetable revised for the winter season"
const STAR_TITLE = "affstar museum night shifts confirmed for december"
const X_TITLE = "affx harbour ferry timetable update announced"

const SETTINGS = {
  markReadOnScroll: false,
  markReadBy: "manually",
  showStatus: "all",
  removeDuplicates: "none",
  enableContextMenu: true,
}

// The first block's lead (12 entries make two blocks of 8; each block has at most one lead).
const lead = (page) => page.locator('.editorial-item[data-editorial-module="lead"]').first()
const leadEntryId = (page) =>
  lead(page)
    .locator("a.article-entry")
    .evaluate((element) => element.dataset.entryId)

// Crafts feed 1's list: Y (8002) is the newest (the phase-1 leader), X (8001) is second-newest,
// S (8010) is starred (the starred history row), plus nine fillers. All the same body length, so
// substance is 0 for everyone and phase-1 scores come from freshness only.
const minutesAgoStamp = (minutesAgo) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
const craftFeedOne = async (page) => {
  await page.route("**/v1/feeds/1/entries?*", async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    const base = data.entries[0]
    const entry = (id, title, minutesAgo, starred = false) => ({
      ...base,
      id,
      feed_id: 1,
      title,
      url: `https://srv.example/${id}`,
      published_at: minutesAgoStamp(minutesAgo),
      status: "unread",
      content: `<p>${"word ".repeat(60)}</p>`,
      enclosures: [],
      starred,
    })
    const entries = [
      entry(Y_ID, "affy2 market rally continues for a third day", 1),
      entry(X_ID, X_TITLE, 2),
      entry(STAR_ID, STAR_TITLE, 30, true),
      ...Array.from({ length: 9 }, (_, i) =>
        entry(8020 + i, `afff${i} filler story number ${i} about the region`, 60 + i * 5),
      ),
    ]
    await route.fulfill({ response, json: { entries, total: entries.length } })
  })
}

// Seeds one read-to-end title in the local reading-history store (the key affinity.js reads).
const seedReadToEnd = async (page) => {
  await page.addInitScript((title) => {
    localStorage.setItem("nf-prominence-read-v1", JSON.stringify([{ title, at: Date.now() }]))
  }, READ_TITLE)
}

const openFeedOne = async (openApp, { learning = true } = {}) => {
  const app = await openApp({
    path: null,
    width: 1280,
    height: 900,
    settings: { ...SETTINGS, learnFromReading: learning },
  })
  await seedReadToEnd(app.page)
  await craftFeedOne(app.page)
  await app.page.goto("/feed/1")
  await expect(cards(app.page).first()).toBeVisible()
  return app
}

// Re-seals the list with in-app navigations (to /history and back via history): coming back is a
// new scope that seals the page again, and the per-session affinity cache then serves the
// already-answered scores synchronously. (/history is excluded from prominence, so the detour
// scores nothing and adds no stars — the sent history, and with it the cache key, is unchanged.)
const reseal = async (page) => {
  await page.locator('nav a[href="/history"]').click()
  await expect(page).toHaveURL(/\/history$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/feed\/1$/)
  await expect(cards(page).first()).toBeVisible()
}

// Waits until the app sent its affinity request (a faulted stand-in still receives the request
// even when it never answers), then lets the response land in the client's cache.
const waitForAffinityRequest = async (mock) => {
  await expect
    .poll(
      async () => {
        const hits = await mock.requests()
        return hits.filter((hit) => hit.includes("v1/affinity")).length
      },
      { timeout: 10_000 },
    )
    .toBeGreaterThanOrEqual(1)
  await new Promise((resolve) => setTimeout(resolve, 300))
}

test.describe("Prominence server affinity (PROMINENCE-AFF)", () => {
  test("PROMINENCE-AFF-1: a scripted high affinity score makes a story lead its block with the server reason", async ({
    openApp,
    mock,
  }) => {
    await mock.affinityScores(`${X_ID}:0.93`)
    const { page, errors } = await openFeedOne(openApp, { learning: true })
    // First seal, before any server response: Y leads on phase-1 values alone.
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    if (RANKING_BUILD) {
      await waitForAffinityRequest(mock)
      const requests = await mock.affinityRequests()
      expect(requests.length).toBeGreaterThanOrEqual(1)
      expect(requests.every((request) => request.prominence)).toBe(true)
      const sent = requests.at(-1)
      expect(sent.candidateIds).toContain(X_ID)
      expect(sent.candidateIds.every((id) => Number.isInteger(id) && id > 0)).toBe(true)
      const starRow = sent.history.find((row) => row.title === STAR_TITLE)
      const readRow = sent.history.find((row) => row.title === READ_TITLE)
      expect(starRow).toBeDefined()
      expect(starRow.id).toBe(STAR_ID, "starred history rows keep their real entry id")
      expect(readRow).toBeDefined()
      // read-to-end history rows carry no id key at all (an explicit null is rejected by the server)
      expect("id" in readRow).toBe(false)
    }
    await reseal(page)

    await expect(lead(page)).toBeVisible()
    if (RANKING_BUILD) {
      // The re-sealed page uses the cached scores: X's server affinity is 1 and X leads.
      await expect.poll(() => leadEntryId(page)).toBe(String(X_ID))
      // The explanation: the server term won and is among the top positive contributions.
      await lead(page).locator(".card-quick-actions").click()
      await page.getByText("Why is this large?", { exact: true }).click()
      await expect(
        page.getByRole("dialog").getByText("Close to what you read to the end or starred"),
      ).toBeVisible()
    } else {
      // Unflagged build: no request was ever sent, so the phase-1 layout stays (Y leads).
      const hits = await mock.requests()
      expect(hits.some((hit) => hit.includes("v1/affinity"))).toBe(false)
      expect(await mock.affinityRequests()).toEqual([])
      await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))
    }
    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("PROMINENCE-AFF-2: a hung affinity request keeps the phase-1 layout", async ({
    openApp,
    mock,
  }) => {
    await mock.affinityScores(`${X_ID}:0.93`)
    await mock.fault("affinity", "hang")
    const { page, errors } = await openFeedOne(openApp, { learning: true })
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    // Past the 1500 ms deadline the request is abandoned; a re-seal keeps the phase-1 layout.
    await page.waitForTimeout(2000)
    if (RANKING_BUILD) {
      await waitForAffinityRequest(mock)
    }
    await reseal(page)
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    const hits = await mock.requests()
    expect(hits.some((hit) => hit.includes("v1/affinity"))).toBe(RANKING_BUILD)
    // Fail-open is silent: no error toast or notification, no page error.
    await expect(page.locator(".arco-notification, .arco-message")).toHaveCount(0)
    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("PROMINENCE-AFF-3: with learn-from-reading off, the request history has no read-to-end titles but still the starred ones", async ({
    openApp,
    mock,
  }) => {
    const { page, errors } = await openFeedOne(openApp, { learning: false })
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    if (RANKING_BUILD) {
      await waitForAffinityRequest(mock)
      const requests = await mock.affinityRequests()
      expect(requests.length).toBeGreaterThanOrEqual(1)
      const historyRows = requests.flatMap((request) => request.history)
      const historyTitles = historyRows.map((row) => row.title)
      expect(historyTitles).toContain(STAR_TITLE, "starred titles are sent even with learning off")
      expect(historyTitles).not.toContain(
        READ_TITLE,
        "consent off: read-to-end titles are never sent",
      )
      expect(historyTitles.some((title) => title.includes("affread"))).toBe(false)
      expect(historyRows.find((row) => row.title === STAR_TITLE)?.id).toBe(
        STAR_ID,
        "the starred row keeps its real entry id",
      )
      expect(historyRows.some((row) => "id" in row && row.id === null)).toBe(
        false,
        "no null-id rows are ever sent",
      )
      expect(historyRows.some((row) => !("id" in row))).toBe(
        false,
        "with consent off no id-less (read-to-end) rows are sent",
      )
    } else {
      const hits = await mock.requests()
      expect(hits.some((hit) => hit.includes("v1/affinity"))).toBe(false)
    }
    await reseal(page)
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))
    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("PROMINENCE-AFF-4: unflagged build sends no affinity request for prominence", async ({
    openApp,
    mock,
  }) => {
    await mock.affinityScores(`${X_ID}:0.93`)
    const { page, errors } = await openFeedOne(openApp, { learning: true })
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))
    await page.waitForTimeout(2000)
    if (RANKING_BUILD) {
      await waitForAffinityRequest(mock)
      await reseal(page)
      // Flagged build: the affinity request carries X as a candidate and is marked, and X leads
      // once cached.
      const requests = await mock.affinityRequests()
      expect(requests.length).toBeGreaterThanOrEqual(1)
      expect(requests.every((request) => request.prominence)).toBe(true)
      expect(requests.some((request) => request.candidateIds.includes(X_ID))).toBe(true)
      await expect(lead(page)).toBeVisible()
      await expect.poll(() => leadEntryId(page)).toBe(String(X_ID))
    } else {
      await reseal(page)
      // Unflagged build: endpoint null means phase 1 only — zero requests, ever.
      const hits = await mock.requests()
      expect(hits.some((hit) => hit.includes("v1/affinity"))).toBe(false)
      expect(await mock.affinityRequests()).toEqual([])
      // The layout stays phase-1: Y still leads.
      await expect(lead(page)).toBeVisible()
      await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))
    }
    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })
})

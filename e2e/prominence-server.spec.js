import process from "node:process"

import { cards, revisitFeedOne } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/**
 * PROMINENCE-SRV-1..5 — phase 2a: the story ranker's cross-feed title-embedding pairs reinforce
 * coverage/readElsewhere on top of the phase-1 cross-feed window (POST
 * /api/story-candidates/v1/near-duplicates, same flag as feed triage's L2).
 *
 * The scenario seeds one story X (entry 8001 in feed 1, crafted through a route on
 * /v1/feeds/1/entries) and three partner entries in feeds 2-4 whose titles share no token with X,
 * so phase 1 cannot match them; the mock's near-duplicates stand-in answers the scripted pairs
 * X~p2 (0.93), X~p3 (0.90), X~p4 (0.88) via /__e2e/nearduppairs. Y (8002) is the newest entry with
 * the longest body, so on the first seal — before any server response — Y leads its block on
 * phase-1 values alone. The pairs response arrives after the first page is sealed (the sealed page
 * never re-lays out), so the scenarios re-seal the list with an in-app navigation (away and back:
 * the per-session record-id cache then serves the pairs synchronously) and assert the lead.
 *
 * Build convention (same as feed-triage.spec.js): every scenario passes in BOTH builds — the CI e2e
 * job builds with VITE_DISCOVER=1 only, so VITE_STORY_CANDIDATE_RANKING is off there. In the
 * unflagged build the endpoint is not wired: zero near-duplicates requests and the phase-1 layout.
 */

const RANKING_BUILD = process.env.VITE_STORY_CANDIDATE_RANKING === "1"

const X_ID = 8001
const Y_ID = 8002

const SETTINGS = {
  markReadOnScroll: false,
  markReadBy: "manually",
  showStatus: "all",
  removeDuplicates: "none",
}

// The first block's lead (12 entries make two blocks of 8; each block has at most one lead).
const lead = (page) => page.locator('.editorial-item[data-editorial-module="lead"]').first()
const leadEntryId = (page) =>
  lead(page)
    .locator("a.article-entry")
    .evaluate((element) => element.dataset.entryId)

// Crafts feed 1's list: Y (8002) is the newest with the longest body (the phase-1 leader), X
// (8001) is second-newest and short, plus ten fillers. All without images, so phase-1 scores come
// from freshness and substance only.
const minutesAgoStamp = (minutesAgo) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
const craftFeedOne = async (page) => {
  await page.route("**/v1/feeds/1/entries?*", async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    const base = data.entries[0]
    const entry = (id, title, minutesAgo, words) => ({
      ...base,
      id,
      feed_id: 1,
      title,
      url: `https://srv.example/${id}`,
      published_at: minutesAgoStamp(minutesAgo),
      status: "unread",
      content: `<p>${"word ".repeat(words)}</p>`,
      enclosures: [],
    })
    const entries = [
      entry(Y_ID, "srvy2 market rally continues for a third day", 1, 400),
      entry(X_ID, "srvx1 harbour reopening timeline announced", 2, 8),
      ...Array.from({ length: 10 }, (_, i) =>
        entry(8003 + i, `srvf${i} filler story number ${i} about the region`, 10 + i * 5, 60),
      ),
    ]
    await route.fulfill({ response, json: { entries, total: entries.length } })
  })
}

// Injects the three cross-feed partners and returns their ids.
const seedPartners = async (mock) => {
  await mock.inject(1, { title: "srvp2 ferry schedule update published", feed: 2 })
  await mock.inject(1, { title: "srvp3 museum night shifts confirmed", feed: 3 })
  await mock.inject(1, { title: "srvp4 tram line extension approved", feed: 4 })
  const body = await mock.json("/v1/entries?search=srvp&limit=10&order=published_at&direction=desc")
  const ids = body.entries.map((entry) => entry.id)
  expect(ids).toHaveLength(3)
  return ids
}

const openFeedOne = async (openApp, { beforeOpen } = {}) => {
  const app = await openApp({ path: null, width: 1280, height: 900, settings: SETTINGS })
  await craftFeedOne(app.page)
  await beforeOpen?.(app.page)
  await app.page.goto("/feed/1")
  await expect(cards(app.page).first()).toBeVisible()
  return app
}

// Waits until the app sent its near-duplicates request (a faulted stand-in still receives the
// request even when it never answers), then lets the response land in the client's cache.
const waitForPairsRequest = async (mock) => {
  await expect
    .poll(
      async () => {
        const hits = await mock.requests()
        return hits.filter((hit) => hit.includes("near-duplicates")).length
      },
      { timeout: 10_000 },
    )
    .toBeGreaterThanOrEqual(1)
  await new Promise((resolve) => setTimeout(resolve, 300))
}

test.describe("Prominence server pairs (PROMINENCE-SRV)", () => {
  test("PROMINENCE-SRV-1: scripted pairs make a story with 3 other sources lead its block", async ({
    openApp,
    mock,
  }) => {
    const [p2, p3, p4] = await seedPartners(mock)
    await mock.nearDupPairs(`${X_ID}:${p2}:0.93,${X_ID}:${p3}:0.9,${X_ID}:${p4}:0.88`)
    const { page, errors } = await openFeedOne(openApp)
    // First seal, before any server response: Y leads on phase-1 values alone.
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    if (RANKING_BUILD) {
      await waitForPairsRequest(mock)
    }
    await revisitFeedOne(page)

    await expect(lead(page)).toBeVisible()
    if (RANKING_BUILD) {
      // The re-sealed page uses the cached pairs: X's coverage is min(1, 3/3) = 1 and X leads.
      await expect.poll(() => leadEntryId(page)).toBe(String(X_ID))
    } else {
      // Unflagged build: no request was ever sent, so the phase-1 layout stays (Y leads).
      const hits = await mock.requests()
      expect(hits.some((hit) => hit.includes("near-duplicates"))).toBe(false)
      expect(await mock.nearDupRequests()).toEqual([])
      await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))
    }
    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("PROMINENCE-SRV-2: a hung near-duplicates request keeps the phase-1 layout", async ({
    openApp,
    mock,
  }) => {
    const [p2, p3, p4] = await seedPartners(mock)
    await mock.nearDupPairs(`${X_ID}:${p2}:0.93,${X_ID}:${p3}:0.9,${X_ID}:${p4}:0.88`)
    await mock.fault("near-duplicates", "hang")
    const { page, errors } = await openFeedOne(openApp)
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    // Past the 1500 ms deadline the request is abandoned; a re-seal keeps the phase-1 layout.
    await page.waitForTimeout(2000)
    if (RANKING_BUILD) {
      await waitForPairsRequest(mock)
    }
    await revisitFeedOne(page)
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    const hits = await mock.requests()
    expect(hits.some((hit) => hit.includes("near-duplicates"))).toBe(RANKING_BUILD)
    // Fail-open is silent: no error toast or notification, no page error.
    await expect(page.locator(".arco-notification, .arco-message")).toHaveCount(0)
    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("PROMINENCE-SRV-3: a 429 near-duplicates answer keeps the phase-1 layout, no error UI", async ({
    openApp,
    mock,
  }) => {
    const [p2, p3, p4] = await seedPartners(mock)
    await mock.nearDupPairs(`${X_ID}:${p2}:0.93,${X_ID}:${p3}:0.9,${X_ID}:${p4}:0.88`)
    await mock.fault("near-duplicates", "429")
    const { page, errors } = await openFeedOne(openApp)
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    if (RANKING_BUILD) {
      await waitForPairsRequest(mock)
    }
    await revisitFeedOne(page)
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))

    const hits = await mock.requests()
    expect(hits.some((hit) => hit.includes("near-duplicates"))).toBe(RANKING_BUILD)
    await expect(page.locator(".arco-notification, .arco-message")).toHaveCount(0)
    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("PROMINENCE-SRV-4: unflagged build sends no near-duplicates request for prominence", async ({
    openApp,
    mock,
  }) => {
    const [p2, p3, p4] = await seedPartners(mock)
    await mock.nearDupPairs(`${X_ID}:${p2}:0.93,${X_ID}:${p3}:0.9,${X_ID}:${p4}:0.88`)
    const { page, errors } = await openFeedOne(openApp)
    await expect(lead(page)).toBeVisible()
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))
    await page.waitForTimeout(2000)
    if (RANKING_BUILD) {
      await waitForPairsRequest(mock)
      await revisitFeedOne(page)
      // Flagged build: the pairs request carries X and the partners, and X leads once cached.
      const requests = await mock.nearDupRequests()
      expect(requests.length).toBeGreaterThanOrEqual(1)
      expect(requests.every((request) => request.prominence)).toBe(true)
      expect(requests.some((request) => request.ids.includes(X_ID))).toBe(true)
      await expect(lead(page)).toBeVisible()
      await expect.poll(() => leadEntryId(page)).toBe(String(X_ID))
    } else {
      await revisitFeedOne(page)
      // Unflagged build: endpoint null means phase 1 only — zero requests, ever.
      const hits = await mock.requests()
      expect(hits.some((hit) => hit.includes("near-duplicates"))).toBe(false)
      expect(await mock.nearDupRequests()).toEqual([])
      // The layout stays phase-1: Y still leads.
      await expect(lead(page)).toBeVisible()
      await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))
    }
    expect(errors).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("PROMINENCE-SRV-5: a list drawn again while the other sources load still asks with them", async ({
    openApp,
    mock,
  }) => {
    const partners = await seedPartners(mock)
    const [p2, p3, p4] = partners
    await mock.nearDupPairs(`${X_ID}:${p2}:0.93,${X_ID}:${p3}:0.9,${X_ID}:${p4}:0.88`)
    const { page, errors } = await openFeedOne(openApp, {
      beforeOpen: (target) =>
        // The window of the last days of every source, on a slow connection.
        target.route(/\/v1\/entries\?order=published_at&.*published_after=/, async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 800))
          await route.continue()
        }),
    })
    await expect.poll(() => leadEntryId(page)).toBe(String(Y_ID))
    if (RANKING_BUILD) {
      await waitForPairsRequest(mock)
      const [first] = await mock.nearDupRequests()
      expect(first.ids).toEqual(expect.arrayContaining([X_ID, ...partners]))
    } else {
      await page.waitForTimeout(1200)
      expect(await mock.nearDupRequests()).toEqual([])
    }
    await revisitFeedOne(page)
    await expect.poll(() => leadEntryId(page)).toBe(String(RANKING_BUILD ? X_ID : Y_ID))
    expect(errors).toEqual([])
  })
})

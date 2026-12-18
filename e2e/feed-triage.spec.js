import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/**
 * FEED-TRIAGE-1..10 — feed triage (dedupe + repeats + SEO clickbait) end to end.
 *
 * The synthetic Miniflux serves `/__e2e/triage`: one big aggregator feed ("Grande Portal", id 90)
 * with 62 entries, including 3 republications of one story (utm/amp URL variants), 2
 * "ATUALIZADO"/site-suffix variants, 1 pair with different numbers (must NOT group), 5 clickbait
 * titles, 5 legitimate "Veja ..." titles, 1 same-feed paraphrase pair, and 43 distinct fillers.
 * The app server proxies /api/story-candidates/* to the mock, whose near-duplicates stand-in
 * answers title-token cosine pairs (same feed included, 72 h, floor 0.92, top 400).
 *
 * Entry ids: 5000-5002 chuva (republished), 5003-5004 incendio (ATUALIZADO), 5005 "3 mortos",
 * 5006 "5 mortos", 5007-5011 clickbait, 5012-5016 "Veja ..." legit, 5017-5018 paraphrase pair.
 *
 * Invariant under test: triage only groups and marks. It never sends a read/unread mutation to
 * Miniflux and never hides anything without an explicit user action.
 */

const SETTINGS = {
  removeDuplicates: "none",
  markReadBy: "manually",
  markReadOnScroll: false,
  showStatus: "all",
}

const CHUVA = [5000, 5001, 5002]
const INCENDIO = [5003, 5004]
const NUMBERS = [5005, 5006]
const BAIT = [5007, 5008, 5009, 5010, 5011]
const VEJA = [5012, 5013, 5014, 5015, 5016]
const PARAPHRASE = [5017, 5018]

const seedTriage = async (mock) => {
  await fetch(`${mock.url}/__e2e/triage`).then((r) => r.json())
}

const openTriage = async (openApp, options = {}) => {
  const { settings, ...rest } = options
  // Tall viewport so the virtualized list renders every row (counts are then exact).
  const app = await openApp({
    path: "/feed/90",
    width: 884,
    height: 12_000,
    settings: { ...SETTINGS, ...settings },
    ...rest,
  })
  await expect(cards(app.page).first()).toBeVisible()
  return app
}

const repeatedToggle = (page, entryId) =>
  page.locator(`[data-testid="repeated-toggle"][data-entry-id="${entryId}"]`)
const badges = (page) => page.locator('[data-testid="clickbait-badge"]')
const badgeFor = (page, entryId) =>
  page.locator(`[data-testid="clickbait-badge"][data-entry-id="${entryId}"]`)
const cardFor = (page, entryId) => page.locator(`a.article-entry[data-entry-id="${entryId}"]`)

const waitForTriage = async (page) => {
  // The triage result arrives asynchronously: wait until the repeated toggles render.
  await expect(page.locator('[data-testid="repeated-toggle"]').first()).toBeVisible()
}

test.describe("Feed Triage (FEED-TRIAGE)", () => {
  test("FEED-TRIAGE-1: repeated articles collapse under the representative with an expandable +N line", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp)
    await waitForTriage(page)

    // Three groups: the 3 republications, the 2 ATUALIZADO variants, the paraphrase pair.
    // The representative is chosen by the triage rules, so find the visible member per group.
    await expect(page.locator('[data-testid="repeated-toggle"]')).toHaveCount(3)
    const visibleOf = async (ids) => {
      const visible = await entryIds(page)
      return visible.filter((id) => ids.includes(id))
    }
    const reps = {}
    for (const [name, group] of [
      ["chuva", CHUVA],
      ["incendio", INCENDIO],
      ["paraphrase", PARAPHRASE],
    ]) {
      const visible = await visibleOf(group)
      expect(visible).toHaveLength(1)
      reps[name] = visible[0]
    }
    await expect(repeatedToggle(page, reps.chuva)).toHaveText("Show 2 repeats")
    await expect(repeatedToggle(page, reps.incendio)).toHaveText("Show 1 repeat")
    await expect(repeatedToggle(page, reps.paraphrase)).toHaveText("Show 1 repeat")

    // Collapsed: only the representative of each group is displayed.
    const collapsed = await entryIds(page)
    for (const group of [CHUVA, INCENDIO, PARAPHRASE]) {
      for (const id of group) {
        if (id !== reps.chuva && id !== reps.incendio && id !== reps.paraphrase) {
          expect(collapsed).not.toContain(id)
        }
      }
    }

    // Expanding reveals every repeat; collapsing hides them again.
    await repeatedToggle(page, reps.chuva).click()
    let expanded = await entryIds(page)
    for (const id of CHUVA) {
      expect(expanded).toContain(id)
    }
    await repeatedToggle(page, reps.chuva).click()
    expanded = await entryIds(page)
    expect(expanded).toContain(reps.chuva)
    expect(expanded).not.toContain(CHUVA.find((id) => id !== reps.chuva))

    // Nothing was sent to Miniflux: triage is a view-only projection.
    expect(await mock.mutations()).toEqual([])
    expect(await mock.readIds()).toEqual([])
  })

  test("FEED-TRIAGE-2: a pair with different numbers ('3 mortos' x '5 mortos') is never grouped", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp)
    await waitForTriage(page)

    // Both entries stay visible and neither carries a repeats toggle.
    for (const id of NUMBERS) {
      await expect(cardFor(page, id)).toBeVisible()
      expect(
        await page.locator(`[data-testid="repeated-toggle"][data-entry-id="${id}"]`).count(),
      ).toBe(0)
    }
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-3: clickbait badge with a signals tooltip; legitimate 'Veja' titles are not badged", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    // Wait for the clickbait badges (L3 runs with the same triage pass).
    await expect(badges(page)).toHaveCount(BAIT.length)
    for (const id of BAIT) {
      await expect(badgeFor(page, id)).toBeVisible()
    }
    for (const id of VEJA) {
      expect(await badgeFor(page, id).count()).toBe(0)
    }

    // The tooltip lists the strongest signals. The badge sits inside the card anchor, so hover is
    // dispatched directly on the badge (pointer events land on the anchor otherwise).
    await badgeFor(page, BAIT[0]).dispatchEvent("mouseover")
    const tooltip = page.locator(".clickbait-tooltip").first()
    await expect(tooltip).toBeVisible()
    await expect(tooltip.locator("li").first()).toBeVisible()
    expect(await tooltip.locator("li").count()).toBeGreaterThanOrEqual(1)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-4: 'Hide clickbait' hides the badged entries and turning it off brings them back", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const hidden = await openTriage(openApp, { settings: { hideClickbait: true } })
    await waitForTriage(hidden.page)
    await expect(badges(hidden.page)).toHaveCount(0)
    for (const id of BAIT) {
      expect(await cardFor(hidden.page, id).count()).toBe(0)
    }
    const hiddenCount = await cards(hidden.page).count()

    // Reversible: with the toggle off the same entries are back and badged again.
    const shown = await openTriage(openApp, { settings: { hideClickbait: false } })
    await waitForTriage(shown.page)
    await expect(badges(shown.page)).toHaveCount(BAIT.length)
    for (const id of BAIT) {
      await expect(cardFor(shown.page, id)).toBeVisible()
    }
    const shownCount = await cards(shown.page).count()
    expect(shownCount).toBe(hiddenCount + BAIT.length)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-5: 'Not clickbait' removes the badge for that item (local feedback)", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    await expect(badges(page)).toHaveCount(BAIT.length)

    // Open the entry's context menu and use the per-item action.
    await cardFor(page, BAIT[0]).click({ button: "right" })
    const action = page.getByRole("menuitem", { name: "Not clickbait" })
    await expect(action).toBeVisible()
    await action.click()

    await expect(badgeFor(page, BAIT[0])).toHaveCount(0)
    // The other badged entries are untouched.
    await expect(badges(page)).toHaveCount(BAIT.length - 1)
    // Local feedback only: nothing goes to the server.
    expect(await mock.mutations()).toEqual([])
    expect(await mock.readIds()).toEqual([])
  })

  test("FEED-TRIAGE-6: a small view (< 40 entries) runs no triage", async ({ openApp, mock }) => {
    // Default dataset: feed 2 has 25 entries, all well spread in time.
    const { page } = await openApp({
      path: "/feed/2",
      settings: SETTINGS,
    })
    await expect(cards(page).first()).toBeVisible()
    await page.waitForTimeout(1500)
    expect(await page.locator('[data-testid="repeated-toggle"]').count()).toBe(0)
    expect(await badges(page).count()).toBe(0)
    const hits = await mock.requests()
    expect(hits.some((hit) => hit.includes("near-duplicates"))).toBe(false)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-7: the feedTriage kill switch disables triage entirely", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp, { settings: { feedTriage: false } })
    await page.waitForTimeout(1500)
    expect(await page.locator('[data-testid="repeated-toggle"]').count()).toBe(0)
    expect(await badges(page).count()).toBe(0)
    // Nothing is collapsed: every repeated entry is displayed.
    const ids = await entryIds(page)
    for (const id of [...CHUVA, ...INCENDIO, ...PARAPHRASE]) {
      expect(ids).toContain(id)
    }
    const hits = await mock.requests()
    expect(hits.some((hit) => hit.includes("near-duplicates"))).toBe(false)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-8: server down (fail-open) keeps L1+L3 — repeats still group, badges still show", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    await mock.fault("near-duplicates", "429")
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    // L1 (canonical URL / normalized title) still groups the republications and ATUALIZADO pair.
    await expect(page.locator('[data-testid="repeated-toggle"]')).toHaveCount(3)
    // L3 still badges the clickbait entries.
    await expect(badges(page)).toHaveCount(BAIT.length)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-9: no title is ever truncated with an ellipsis (3 viewports, dark and light)", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const viewports = [
      [390, 844],
      [951, 669],
      [1280, 800],
    ]
    for (const [width, height] of viewports) {
      for (const themeMode of ["dark", "light"]) {
        const { page } = await openTriage(openApp, {
          width,
          height,
          settings: { themeMode },
        })
        await expect(cards(page).first()).toBeVisible()
        await waitForTriage(page)
        // Scroll through the list so virtualized rows render too.
        await page.evaluate(async () => {
          const scroller = document.querySelector(".entry-list") ?? document.scrollingElement
          const target = scroller?.scrollHeight ?? document.body.scrollHeight
          for (let y = 0; y < target; y += 400) {
            if (scroller && "scrollTop" in scroller) {
              scroller.scrollTop = y
            } else {
              window.scrollTo(0, y)
            }
            await new Promise((resolve) => setTimeout(resolve, 30))
          }
        })
        const titles = await page.locator(".article-entry-title").allTextContents()
        expect(titles.length).toBeGreaterThan(0)
        for (const title of titles) {
          expect(title).not.toContain("…")
          expect(title.endsWith("...")).toBe(false)
        }
      }
    }
  })

  test("FEED-TRIAGE-10: triage never marks anything as read", async ({ openApp, mock }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    // Interact with the triage UI: expand a group and trigger a badge tooltip.
    await page.locator('[data-testid="repeated-toggle"]').first().click()
    await badgeFor(page, BAIT[0]).dispatchEvent("mouseover")
    await page.waitForTimeout(500)
    expect(await mock.mutations()).toEqual([])
    expect(await mock.readIds()).toEqual([])
    // Every entry is still unread on the server side.
    const state = await mock.state()
    expect(state.read).toEqual([])
  })
})

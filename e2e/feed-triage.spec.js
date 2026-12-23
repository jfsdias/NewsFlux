import process from "node:process"

import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/**
 * FEED-TRIAGE-1..15 — feed triage (dedupe + repeats + SEO clickbait + LLM review) end to end.
 *
 * The synthetic Miniflux serves `/__e2e/triage`: one big aggregator feed ("Grande Portal", id 90)
 * with 63 entries, including 3 republications of one story (utm/amp URL variants), 2
 * "ATUALIZADO"/site-suffix variants, 1 pair with different numbers (must NOT group), 5 clickbait
 * titles, 5 legitimate "Veja ..." titles, 1 same-feed paraphrase pair, 43 distinct fillers and 1
 * uncertain-band entry (5062) that only the mocked LLM review confirms (FEED-TRIAGE-11).
 * The app server proxies /api/story-candidates/* to the mock, whose near-duplicates stand-in
 * answers title-token cosine pairs (same feed included, 72 h, raw pairs down to the 0.85 review
 * floor, top 400, near_dup_min_cosine 0.92 echoed) and whose triage-review stand-in answers
 * verdicts in "ok" mode (default: available:false).
 *
 * `/__e2e/triage-lowvocab` serves the OLD low-vocabulary content: 150 distinct short entries
 * ("Boletim do Tribunal", id 91) whose bodies are the shared filler repeated (>= 80 words, a
 * SimHash within Hamming 3 of every other entry, but < 40 distinct tokens). FEED-TRIAGE-14
 * asserts they do NOT collapse.
 *
 * Entry ids: 5000-5002 chuva (republished), 5003-5004 incendio (ATUALIZADO), 5005 "3 mortos",
 * 5006 "5 mortos", 5007-5011 clickbait, 5012-5016 "Veja ..." legit, 5017-5018 paraphrase pair,
 * 5019-5061 fillers, 5062 uncertain-band "Entenda ..." entry; 6000-6149 the low-vocab entries.
 *
 * Invariant under test: triage only groups and marks. It never sends a read/unread mutation to
 * Miniflux and never hides anything without an explicit user action. The LLM review only
 * confirms or clears marks inside the uncertain band and never overrides heuristic hits,
 * the number/negation vetoes or the owner's "not clickbait" feedback.
 *
 * Build convention (same as e2e/sim-profile.spec.js): every scenario ID passes in BOTH builds —
 * the CI e2e job builds with VITE_DISCOVER=1 only, so VITE_STORY_CANDIDATE_RANKING is off there.
 * L1 (local) and L3 run in both builds; the L2 near-duplicates and the LLM triage-review calls
 * exist only in the flagged build. FEED-TRIAGE-11..13 therefore branch on RANKING_BUILD: in the
 * flagged build they exercise the review; in the unflagged build they assert the feature leaves
 * no trace — no near-duplicates/review request and no LLM badge, marks exactly as L1+L3 left
 * them. FEED-TRIAGE-14 passes in both builds (the low-vocab view must not collapse either way).
 */

const RANKING_BUILD = process.env.VITE_STORY_CANDIDATE_RANKING === "1"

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
const UNCERTAIN = 5062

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

// Triage's L2 near-duplicates call must never happen in these scenarios (small view / kill
// switch). Prominence's phase-2a pairs call uses the same endpoint in the flagged build but is
// marked with the x-newsflux-prominence-pairs header, so the mock's request records separate the
// two callers. In the unflagged build the endpoint is not wired at all: zero requests.
const noTriageL2Request = async (mock) => {
  const requests = await mock.nearDupRequests()
  expect(requests.filter((request) => !request.prominence)).toEqual([])
  if (!RANKING_BUILD) {
    const hits = await mock.requests()
    expect(hits.some((hit) => hit.includes("near-duplicates"))).toBe(false)
    expect(requests).toEqual([])
  }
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
    await noTriageL2Request(mock)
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
    await noTriageL2Request(mock)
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

  test("FEED-TRIAGE-9: no title is ever truncated with an ellipsis (4 viewports, dark and light)", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const viewports = [
      [390, 844],
      [475, 751], // Z Fold closed: a narrow touch viewport
      [951, 669],
      [1280, 800],
    ]
    for (const [width, height] of viewports) {
      for (const themeMode of ["dark", "light"]) {
        const { page } = await openTriage(openApp, {
          width,
          height,
          touch: width <= 475,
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
        const titles = page.locator(".article-entry-title")
        const count = await titles.count()
        expect(count).toBeGreaterThan(0)
        // Assert with computed styles and geometry, not DOM text: a CSS ellipsis does not change
        // textContent. A title is only acceptable when it is NOT ellipsized, or when it fits
        // (scrollWidth <= clientWidth), and it must never be line-clamped.
        for (let index = 0; index < count; index += 1) {
          const info = await titles.nth(index).evaluate((node) => {
            const style = getComputedStyle(node)
            return {
              text: node.textContent ?? "",
              textOverflow: style.textOverflow,
              lineClamp:
                style.webkitLineClamp ?? style.getPropertyValue("-webkit-line-clamp") ?? "none",
              scrollWidth: node.scrollWidth,
              clientWidth: node.clientWidth,
            }
          })
          expect(info.text).not.toContain("…")
          expect(info.text.endsWith("...")).toBe(false)
          expect(
            ["none", "", "unset"].includes(info.lineClamp),
            `no -webkit-line-clamp on titles (got ${info.lineClamp})`,
          ).toBe(true)
          expect(
            info.textOverflow !== "ellipsis" || info.scrollWidth <= info.clientWidth,
            `title is not clipped by an ellipsis (text-overflow: ${info.textOverflow}, scrollWidth ${info.scrollWidth} > clientWidth ${info.clientWidth})`,
          ).toBe(true)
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

  test("FEED-TRIAGE-11: a mocked review upgrades an uncertain mark (LLM badge, band only)", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    await mock.triageReview("ok")
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    if (!RANKING_BUILD) {
      // Unflagged build: the review feature leaves no trace — no request, no LLM badge, the
      // marks stay exactly as L1+L3 left them.
      await page.waitForTimeout(1500)
      expect(await mock.triageReviewRequests()).toEqual([])
      const hits = await mock.requests()
      expect(hits.some((hit) => hit.includes("triage-review"))).toBe(false)
      await expect(badges(page)).toHaveCount(BAIT.length)
      await expect(badgeFor(page, UNCERTAIN)).toHaveCount(0)
      await expect(page.locator('[data-testid="repeated-toggle"]')).toHaveCount(3)
      expect(await mock.mutations()).toEqual([])
      return
    }
    // The review request carried only the uncertain band: titles only, <= 40 items. (The L1+L3
    // marks publish before L2 answers, so poll until the review request has been sent.)
    await expect
      .poll(
        async () => {
          const requests = await mock.triageReviewRequests()
          return requests.length
        },
        { timeout: 10_000 },
      )
      .toBeGreaterThan(0)
    const reviewRequests = await mock.triageReviewRequests()
    for (const request of reviewRequests) {
      expect(request.items).toBeLessThanOrEqual(40)
      expect(request.titlesOnly).toBe(true)
      expect(request.apiKey).toBe("e2e-token")
    }
    const allKinds = new Set(reviewRequests.flatMap((request) => request.kinds))
    expect(allKinds.has("clickbait")).toBe(true)
    // The uncertain "Entenda ..." entry (score in [0.35, 0.70), below the 0.57 threshold) is
    // confirmed by the review and gets the badge with the LLM signal.
    await expect(badgeFor(page, UNCERTAIN)).toBeVisible()
    await badgeFor(page, UNCERTAIN).dispatchEvent("mouseover")
    await expect(page.locator('[data-testid="clickbait-tooltip"]')).toContainText("LLM review")
    // The 5 real clickbait entries stay badged; the "Veja ..." band entries are cleared, not badged.
    await expect(badges(page)).toHaveCount(BAIT.length + 1)
    for (const id of VEJA) {
      await expect(badgeFor(page, id)).toHaveCount(0)
    }
    // The vetoed 3/5-mortos pair stays ungrouped even though the review "confirmed" it.
    await expect(page.locator('[data-testid="repeated-toggle"]')).toHaveCount(3)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-12: endpoint unavailable leaves the marks unchanged, with no error toast", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    await mock.fault("triage-review", "429")
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    if (RANKING_BUILD) {
      // The review was attempted (band items exist) but failed: marks stay exactly as L1+L3
      // left them. (The L1+L3 marks publish before L2 answers, so poll until the request was sent.)
      await expect
        .poll(
          async () => {
            const hits = await mock.requests()
            return hits.some((hit) => hit.includes("triage-review"))
          },
          {
            timeout: 10_000,
          },
        )
        .toBe(true)
    } else {
      // Unflagged build: the review endpoint is not wired at all — no request is ever sent.
      await page.waitForTimeout(1500)
      const hits = await mock.requests()
      expect(hits.some((hit) => hit.includes("triage-review"))).toBe(false)
      expect(await mock.triageReviewRequests()).toEqual([])
    }
    await expect(badges(page)).toHaveCount(BAIT.length)
    await expect(badgeFor(page, UNCERTAIN)).toHaveCount(0)
    await expect(page.locator('[data-testid="repeated-toggle"]')).toHaveCount(3)
    // Fail-open is silent: no error toast or notification.
    await expect(page.locator(".arco-notification, .arco-message")).toHaveCount(0)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-13: a hung near-duplicates request still publishes the L1+L3 marks", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    // The L2 mock never answers at all: the client must publish L1+L3 immediately and only then
    // give up on L2 within its own timeout.
    await mock.fault("near-duplicates", "hang")
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    // L1 still groups the republications, the ATUALIZADO pair and the paraphrase pair.
    await expect(page.locator('[data-testid="repeated-toggle"]')).toHaveCount(3)
    // L3 still badges the clickbait entries.
    await expect(badges(page)).toHaveCount(BAIT.length)
    const hits = await mock.requests()
    // In the unflagged build the L2 endpoint is not wired: no near-duplicates request at all,
    // and no review request either — L1+L3 alone produced the marks above.
    expect(hits.some((hit) => hit.includes("near-duplicates"))).toBe(RANKING_BUILD)
    expect(hits.some((hit) => hit.includes("triage-review"))).toBe(false)
    // Fail-open is silent: no error toast or notification.
    await expect(page.locator(".arco-notification, .arco-message")).toHaveCount(0)
    expect(await mock.mutations()).toEqual([])
    expect(await mock.readIds()).toEqual([])
  })

  test("FEED-TRIAGE-14: 150 distinct low-vocabulary short entries (the OLD mock content) do NOT collapse", async ({
    openApp,
    mock,
  }) => {
    // /__e2e/triage-lowvocab: 150 entries whose bodies are the shared filler repeated (>= 80
    // words, so each gets a SimHash within Hamming 3 of the others, but < 40 distinct tokens).
    // Under the old L1 SimHash rule the whole view collapsed into one group of 150.
    await fetch(`${mock.url}/__e2e/triage-lowvocab`).then((r) => r.json())
    const { page } = await openApp({
      path: "/feed/91",
      width: 884,
      height: 900,
      settings: SETTINGS,
    })
    await expect(cards(page).first()).toBeVisible()
    // No repeated-toggle may ever render: any collapsed group would show one.
    await page.waitForTimeout(2500)
    expect(await page.locator('[data-testid="repeated-toggle"]').count()).toBe(0)
    // Scroll the whole virtualized list with the wheel (as the other list specs do) and collect
    // every rendered card id: all 150 entries stay visible, none is collapsed away.
    const scroller = page
      .locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
      .first()
    await expect(scroller.locator("[role=list] a.article-entry").first()).toBeVisible()
    // Wait until the whole 150-entry list is loaded and tall enough to scroll.
    await expect
      .poll(
        async () =>
          page.evaluate((selector) => {
            const element = document.querySelector(selector)
            return element ? element.scrollHeight - element.clientHeight : 0
          }, ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper"),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(3000)
    const box = await scroller.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    const seen = new Set(await entryIds(page))
    const atEnd = async () =>
      page.evaluate((selector) => {
        const element = document.querySelector(selector)
        return element ? element.scrollTop + element.clientHeight >= element.scrollHeight - 1 : true
      }, ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
    // The second page of the list is asked for at the end of the first: that end is only the real
    // one when nothing arrives for a second.
    let stepsAtEnd = 0
    for (let step = 0; step < 300 && seen.size < 150 && stepsAtEnd < 25; step += 1) {
      await page.mouse.wheel(0, 500)
      await page.waitForTimeout(40)
      for (const id of await entryIds(page)) {
        seen.add(id)
      }
      stepsAtEnd = (await atEnd()) ? stepsAtEnd + 1 : 0
    }
    // Final passes: settle at the bottom, then scroll back to the top, collecting throughout.
    await page.waitForTimeout(200)
    for (const id of await entryIds(page)) {
      seen.add(id)
    }
    await page.mouse.wheel(0, -100_000)
    await page.waitForTimeout(300)
    for (const id of await entryIds(page)) {
      seen.add(id)
    }
    expect(seen.size).toBe(150)
    // Triage ran (large view) but grouped nothing; nothing was hidden or mutated.
    expect(await mock.mutations()).toEqual([])
    expect(await mock.readIds()).toEqual([])
  })

  test("FEED-TRIAGE-15: list resume/continuity works with feed triage on and collapsed groups present", async ({
    openApp,
    mock,
  }) => {
    // Coverage gap (NF-E03-2 with triage): the reading-continuity resume must work on a triaged
    // view — collapsed groups present — and the resume itself must stay view-only.
    await seedTriage(mock)
    const { page } = await openApp({
      path: "/feed/90",
      width: 884,
      height: 900,
      settings: { ...SETTINGS, markReadOnScroll: true },
    })
    const list = page.locator(
      ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper",
    )
    await expect(list.locator("[role=list] a.article-entry").first()).toBeVisible()
    await waitForTriage(page)
    // Triage ran on this large feed view and collapsed the three repeated groups.
    await expect(page.locator('[data-testid="repeated-toggle"]')).toHaveCount(3)

    // Scroll deep into the list: a continuity record is saved for this scope.
    await list.hover()
    await page.mouse.wheel(0, 2500)
    await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(300)
    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            JSON.parse(localStorage.getItem("reading-continuity-v1") || "{}").records?.length || 0,
        ),
      )
      .toBeGreaterThan(0)

    // markReadOnScroll sends the rows this scroll passed in a delayed batch. Wait for it, or it can
    // land after the snapshot below and look like a write made by the resume.
    await expect.poll(() => mock.mutations()).not.toEqual([])

    // Reload: the resume affordance appears and restores the position, without any mutation.
    const mutationsBefore = await mock.mutations()
    await page.reload()
    const resume = page.getByRole("button", { name: "Resume list position" })
    await expect(resume).toBeVisible()
    await resume.click()
    await expect(resume).toBeHidden()
    await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(300)
    expect(await mock.mutations()).toEqual(mutationsBefore)

    // With the position restored, scroll back to the top: triage still collapses the same groups
    // (the representatives sit at the top of the list, so the toggles render there).
    // The list corrects the restored position for about 150 ms and pulls an earlier scroll back.
    await list.hover()
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, -100_000)
        await page.waitForTimeout(200)
        return list.evaluate((node) => node.scrollTop)
      })
      .toBe(0)
    await waitForTriage(page)
    await expect(page.locator('[data-testid="repeated-toggle"]')).toHaveCount(3)
    const visible = await entryIds(page)
    const reps = {}
    for (const [name, group] of [
      ["chuva", CHUVA],
      ["incendio", INCENDIO],
      ["paraphrase", PARAPHRASE],
    ]) {
      const visibleOfGroup = visible.filter((id) => group.includes(id))
      expect(visibleOfGroup).toHaveLength(1)
      reps[name] = visibleOfGroup[0]
    }
    for (const group of [CHUVA, INCENDIO, PARAPHRASE]) {
      for (const id of group) {
        if (id !== reps.chuva && id !== reps.incendio && id !== reps.paraphrase) {
          expect(visible).not.toContain(id)
        }
      }
    }
  })
})

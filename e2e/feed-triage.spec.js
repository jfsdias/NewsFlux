import process from "node:process"

import { cards, entryIds } from "./support/app.js"
import { LANDSCAPE } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { scrollStandsStill } from "./support/touch.js"

/**
 * FEED-TRIAGE — feed triage (repeats of one story in one feed) end to end.
 *
 * The synthetic Miniflux serves `/__e2e/triage`: one big aggregator feed ("Grande Portal", id 90)
 * with 63 entries, including 3 republications of one story (utm/amp URL variants), 2
 * "ATUALIZADO"/site-suffix variants, 1 pair with different numbers (must NOT group), 1 same-feed
 * paraphrase pair and 43 distinct fillers. A few of its titles are not news and stand in the row at
 * the end of the list (e2e/not-news.spec.js).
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
 * 5006 "5 mortos", 5017-5018 paraphrase pair, 5019-5061 fillers; 6000-6149 the low-vocab entries.
 *
 * Invariant under test: triage only groups. It never sends a read/unread mutation to Miniflux and
 * never hides anything the reader cannot open in place. The LLM review only confirms or clears
 * uncertain pairs and never overrides heuristic hits or the number/negation vetoes.
 *
 * Build convention (same as e2e/sim-profile.spec.js): every scenario ID passes in BOTH builds —
 * the CI e2e job builds with VITE_DISCOVER=1 only, so VITE_STORY_CANDIDATE_RANKING is off there.
 * L1 (local) runs in both builds; the L2 near-duplicates and the LLM triage-review calls exist only
 * in the flagged build. FEED-TRIAGE-11..13 therefore branch on RANKING_BUILD: in the flagged build
 * they exercise the review; in the unflagged build they assert the feature leaves no trace — no
 * near-duplicates/review request, groups exactly as L1 left them. FEED-TRIAGE-14 passes in both
 * builds (the low-vocab view must not collapse either way).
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

const groupedCard = (page, entryId) =>
  page.locator(`a.article-entry[data-story-copies][data-entry-id="${entryId}"]`)
const cardFor = (page, entryId) => page.locator(`a.article-entry[data-entry-id="${entryId}"]`)

const waitForTriage = async (page) => {
  // The triage result arrives asynchronously: wait until the grouped cards render.
  await expect(page.locator("a.article-entry[data-story-copies]").first()).toBeVisible()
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

/**
 * Goes down the whole list by itself, in steps of `step`, and stops until it is at rest where more
 * stories load: the most that a story on screen moved from one frame to the next, the steps apart.
 */
const measureJumps = (page, step) =>
  page
    .locator(".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
    .first()
    .evaluate(async (node, distance) => {
      // Frames without a change of the list's height: the server's word comes a moment after.
      const REST = 40
      // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
      const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      const readTops = () =>
        new Map(
          Array.from(node.querySelectorAll("a.article-entry[data-entry-id]"), (card) => [
            card.dataset.entryId,
            card.getBoundingClientRect(),
          ])
            .filter(([, { bottom, top }]) => bottom > 0 && top < innerHeight)
            .map(([id, { top }]) => [id, top]),
        )
      let height = node.scrollHeight
      let tops = readTops()
      const watch = async (moved, frames) => {
        let expected = moved
        let least = frames
        let most = 0
        for (let still = 0; still < least;) {
          await nextFrame()
          const now = readTops()
          for (const [id, top] of now) {
            most = Math.max(most, Math.abs((tops.get(id) ?? top + expected) - top - expected))
          }
          tops = now
          expected = 0
          if (node.scrollHeight - height > innerHeight) {
            least = REST
          }
          still = node.scrollHeight === height ? still + 1 : 0
          height = node.scrollHeight
        }
        return most
      }

      await watch(0, REST)
      let most = 0
      for (let atEnd = 0; atEnd < 4;) {
        const before = height
        const moved = Math.min(distance, height - node.clientHeight - node.scrollTop)
        node.scrollBy(0, moved)
        most = Math.max(most, await watch(moved, 4))
        atEnd = moved < 1 && height === before ? atEnd + 1 : 0
      }
      node.scrollTo(0, 0)
      return Math.round(most)
    }, step)

test.describe("Feed Triage (FEED-TRIAGE)", () => {
  test("FEED-TRIAGE-1: repeated articles collapse under the representative with every version reachable in the menu", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    const { page } = await openTriage(openApp)
    await waitForTriage(page)

    // Three groups: the 3 republications, the 2 ATUALIZADO variants, the paraphrase pair.
    // The representative is chosen by the triage rules, so find the visible member per group.
    await expect(page.locator("a.article-entry[data-story-copies]")).toHaveCount(3)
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
    await expect(groupedCard(page, reps.chuva)).toHaveAttribute("data-story-copies", "2")
    await expect(groupedCard(page, reps.incendio)).toHaveAttribute("data-story-copies", "1")
    await expect(groupedCard(page, reps.paraphrase)).toHaveAttribute("data-story-copies", "1")

    // Collapsed: only the representative of each group is displayed.
    const collapsed = await entryIds(page)
    for (const group of [CHUVA, INCENDIO, PARAPHRASE]) {
      for (const id of group) {
        if (id !== reps.chuva && id !== reps.incendio && id !== reps.paraphrase) {
          expect(collapsed).not.toContain(id)
        }
      }
    }

    for (const [name, group] of [
      ["chuva", CHUVA],
      ["incendio", INCENDIO],
      ["paraphrase", PARAPHRASE],
    ]) {
      await groupedCard(page, reps[name]).click({ button: "right" })
      await page.getByText("Other versions", { exact: true }).click()
      const copies = page.locator(".story-copy")
      await expect(copies).toHaveCount(group.length - 1)
      expect(
        await copies.evaluateAll((nodes) =>
          nodes.map((node) => Number(node.dataset.copyId)).toSorted((a, b) => a - b),
        ),
      ).toEqual(group.filter((id) => id !== reps[name]))
      await page.locator(".list-sheet-wrap .accessible-modal-close-button").click()
      await expect(copies).toHaveCount(0)
      expect(await entryIds(page)).toEqual(collapsed)
    }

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

    // Both entries stay visible and neither carries a copies marker.
    for (const id of NUMBERS) {
      await expect(cardFor(page, id)).toBeVisible()
      expect(
        await page.locator(`a.article-entry[data-story-copies][data-entry-id="${id}"]`).count(),
      ).toBe(0)
    }
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-6: a small view (< 40 entries) runs no triage", async ({ openApp, mock }) => {
    // Default dataset: feed 2 has 25 entries, all well spread in time.
    const { page } = await openApp({
      path: "/feed/2",
      settings: SETTINGS,
    })
    await expect(cards(page).first()).toBeVisible()
    await page.waitForTimeout(1500)
    expect(await page.locator("a.article-entry[data-story-copies]").count()).toBe(0)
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
    expect(await page.locator("a.article-entry[data-story-copies]").count()).toBe(0)
    // Nothing is collapsed: every repeated entry is displayed.
    const ids = await entryIds(page)
    for (const id of [...CHUVA, ...INCENDIO, ...PARAPHRASE]) {
      expect(ids).toContain(id)
    }
    await noTriageL2Request(mock)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-8: server down (fail-open) keeps L1 — repeats still group", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    await mock.fault("near-duplicates", "429")
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    // L1 (canonical URL / normalized title) still groups the republications and ATUALIZADO pair.
    await expect(page.locator("a.article-entry[data-story-copies]")).toHaveCount(3)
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
    // Interact with the triage UI: inspect a group.
    await page.locator("a.article-entry[data-story-copies]").first().click({ button: "right" })
    await page.getByText("Other versions", { exact: true }).click()
    await page.locator(".list-sheet-wrap .accessible-modal-close-button").click()
    await page.waitForTimeout(500)
    expect(await mock.mutations()).toEqual([])
    expect(await mock.readIds()).toEqual([])
    // Every entry is still unread on the server side.
    const state = await mock.state()
    expect(state.read).toEqual([])
  })

  test("FEED-TRIAGE-11: the review is asked about uncertain pairs only, and never joins two different facts", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    await mock.triageReview("ok")
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    if (RANKING_BUILD) {
      // The L1 groups show before L2 answers, so poll until the review request has been sent.
      await expect
        .poll(
          async () => {
            const requests = await mock.triageReviewRequests()
            return requests.length
          },
          { timeout: 10_000 },
        )
        .toBeGreaterThan(0)
      for (const request of await mock.triageReviewRequests()) {
        expect(request.items).toBeLessThanOrEqual(40)
        expect(request.titlesOnly).toBe(true)
        expect(request.apiKey).toBe("e2e-token")
        expect(request.kinds).toEqual(["dup_pair"])
      }
    } else {
      // Unflagged build: the review feature leaves no trace.
      await page.waitForTimeout(1500)
      expect(await mock.triageReviewRequests()).toEqual([])
      const hits = await mock.requests()
      expect(hits.some((hit) => hit.includes("triage-review"))).toBe(false)
    }
    // The vetoed 3/5-mortos pair stays ungrouped even though the review "confirms" it.
    await expect(page.locator("a.article-entry[data-story-copies]")).toHaveCount(3)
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
      // The review was attempted (band items exist) but failed: marks stay exactly as L1
      // left them. (The L1 marks publish before L2 answers, so poll until the request was sent.)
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
    await expect(page.locator("a.article-entry[data-story-copies]")).toHaveCount(3)
    // Fail-open is silent: no error toast or notification.
    await expect(page.locator(".arco-notification, .arco-message")).toHaveCount(0)
    expect(await mock.mutations()).toEqual([])
  })

  test("FEED-TRIAGE-13: a hung near-duplicates request still publishes the L1 marks", async ({
    openApp,
    mock,
  }) => {
    await seedTriage(mock)
    // The L2 mock never answers at all: the client must publish L1 immediately and only then
    // give up on L2 within its own timeout.
    await mock.fault("near-duplicates", "hang")
    const { page } = await openTriage(openApp)
    await waitForTriage(page)
    // L1 still groups the republications, the ATUALIZADO pair and the paraphrase pair.
    await expect(page.locator("a.article-entry[data-story-copies]")).toHaveCount(3)
    const hits = await mock.requests()
    // In the unflagged build the L2 endpoint is not wired: no near-duplicates request at all,
    // and no review request either — L1 alone produced the marks above.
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
    // No copies marker may ever render: any collapsed group would show one.
    await page.waitForTimeout(2500)
    expect(await page.locator("a.article-entry[data-story-copies]").count()).toBe(0)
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
    // The second page of the list is asked for at the end of the first. That end is only the real
    // one when the last page has actually been answered: the load-more marker stays at the end of
    // the list until then (LoadMoreSentinel), and its answer is the one request that carries the
    // cursor, so wait for both — a marker that flickers away on a re-render is not an answer.
    let secondPageAnswered = false
    page.on("response", (response) => {
      const url = new URL(response.url())
      if (
        response.ok() &&
        url.pathname === "/v1/feeds/91/entries" &&
        (url.searchParams.has("before_entry_id") || url.searchParams.has("published_before"))
      ) {
        secondPageAnswered = true
      }
    })
    await expect(page.locator(".load-more-container")).toBeVisible()
    const allPagesIn = async () =>
      secondPageAnswered && (await page.locator(".load-more-container").count()) === 0
    const nextFrames = () =>
      page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
    // Walk the list down and back up in steps smaller than the viewport, letting the virtualizer
    // render each window: a row that never renders is never counted, however fast the wheel turns.
    const walk = async (delta) => {
      for (let step = 0; step < 600 && seen.size < 150; step += 1) {
        await page.mouse.wheel(0, delta)
        await nextFrames()
        for (const id of await entryIds(page)) {
          seen.add(id)
        }
        const atLimit =
          delta > 0
            ? (await atEnd()) && (await allPagesIn())
            : await page.evaluate((selector) => {
                const element = document.querySelector(selector)
                return element ? element.scrollTop <= 0 : true
              }, ".entry-list.adaptive-scroll-area-native, .entry-list .simplebar-content-wrapper")
        if (atLimit) {
          break
        }
      }
    }
    await walk(800)
    await walk(-800)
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
    await expect(page.locator("a.article-entry[data-story-copies]")).toHaveCount(3)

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

    // markReadOnScroll sends the rows this scroll passed in a delayed batch, and their copies follow
    // in another. Wait for both, or one can land after the snapshot below and look like a write made
    // by the resume.
    await expect
      .poll(() => mock.readIds())
      .toEqual(expect.arrayContaining([...CHUVA, ...INCENDIO, ...PARAPHRASE]))
    // The wheel can leave the list still sliding, and a row that passes on the last frames is
    // batched a moment later: with the list at rest, wait until the mutation log has stopped
    // growing, so the snapshot below cannot miss a batch still on its way.
    await scrollStandsStill(page)
    await expect
      .poll(
        async () => {
          const sent = await mock.mutations()
          await page.waitForTimeout(150)
          const now = await mock.mutations()
          return now.length - sent.length
        },
        { timeout: 10_000 },
      )
      .toBe(0)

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
    await expect(page.locator("a.article-entry[data-story-copies]")).toHaveCount(3)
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

  for (const [name, size, step] of [
    ["phone", { width: 420, height: 912 }, 400],
    ["open-duo", LANDSCAPE, 240],
  ]) {
    test(`FEED-TRIAGE-STAY-${name}: versions that load later fold into the stories already in the list, and move nothing`, async ({
      openApp,
      mock,
    }) => {
      await mock.dataset("sidebar")
      // Among the first hundred stories, and again, older, further back than those.
      const titles = [
        "Night ferries return",
        "The museum opens its cellar",
        "Rain over the plateau",
      ]
      for (const [index, title] of titles.entries()) {
        await mock.inject(1, { title, age: 10 + index * 200 })
        await mock.inject(1, { title, age: 5000 + index * 200 })
      }
      const { page } = await openApp({ path: "/all", touch: true, ...size, settings: SETTINGS })
      const [title] = titles
      const story = page.getByRole("link", { name: title })
      await expect(story).toBeVisible()
      await expect(story).not.toHaveAttribute("data-story-copies")
      if (RANKING_BUILD) {
        // The server's word on the first hundred comes a moment later, and joins some of them.
        await expect
          .poll(() => mock.triageReviewRequests().then(({ length }) => length))
          .toBeGreaterThan(0)
      }
      expect(await measureJumps(page, step)).toBeLessThanOrEqual(1)
      await expect(story).toHaveCount(1)
      await expect(story).toBeInViewport()
      await expect(story).toHaveAttribute("data-story-copies")
    })
  }
})

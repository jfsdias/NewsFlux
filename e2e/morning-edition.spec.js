import { writeFileSync } from "node:fs"
import process from "node:process"

import { expect, test } from "./support/fixtures.js"

/*
 * MAGAZINE — Catch up as a magazine you leaf through (docs/design/morning-edition.md). The mock
 * swaps in an invented account: 22 unread stories in three folders (Cities 8, Kitchen 7, Science
 * Desk 7; oldest first) and a fourth folder with nothing unread. Five have no image (503, 509, 511,
 * 516, 518). Pages never mix folders; turning forward marks the page left read (starred excepted).
 */

const INNER_LANDSCAPE = { width: 951, height: 669 }
const OUTER_LANDSCAPE = { width: 678, height: 466 }
const OUTER_PORTRAIT = { width: 466, height: 678 }
const AI_BUILD = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
const SECTIONS = {
  11: [501, 504, 508, 511, 514, 517, 520, 523],
  12: [502, 505, 509, 512, 515, 518, 521],
  13: [503, 506, 510, 513, 516, 519, 522],
}
const SECTION_OF = new Map(
  Object.entries(SECTIONS).flatMap(([section, ids]) => ids.map((id) => [id, section])),
)
// The pages of the inner screen. A page holds only whole cards, and Science Desk has two very long
// headlines, one of which fits beside no other story, so it runs to three pages there.
const SECTION_NAMES = [
  "Cities",
  "Cities",
  "Kitchen",
  "Kitchen",
  "Science Desk",
  "Science Desk",
  "Science Desk",
]
// Set MORNING_SCREENSHOTS=1 to keep a picture of each posture under test-results/magazine.
const SCREENSHOTS = process.env.MORNING_SCREENSHOTS === "1"

const openMagazine = async (
  openApp,
  mock,
  viewport,
  settings = {},
  { provisionedApiKey = false } = {},
) => {
  await mock.dataset("morning")
  const opened = await openApp({
    path: "/catch-up",
    ...viewport,
    touch: true,
    provisionedApiKey,
    settings: { markReadBy: "manually", ...settings },
  })
  await expect(opened.page.getByTestId("magazine-lead").first()).toBeVisible()
  return opened
}

// A summary answer in the shape the Summary API answers (schema 2), as reader-summarize.spec.js
// mocks it: the AI build's Catch up scenarios answer the catalog and the summary themselves.
const SUMMARY_TEXT = "Two early boats carry the shift workers across the canal."
const catalog = {
  schema_version: "1",
  default_model_id: "s5-free",
  profile_version: "summary-profile-v1",
  default_profile: {},
  models: [
    {
      id: "s5-free",
      label: "S5",
      provider: "LiteLLM",
      available: true,
      unavailable_reason: null,
      requires_paid_authorization: false,
      pricing: {
        status: "operator_declared_zero",
        input_usd_per_million: "0",
        output_usd_per_million: "0",
      },
      limits: {
        max_input_tokens: 4096,
        max_output_tokens: 2048,
        requests_per_minute: 5,
        timeout_seconds: 25,
      },
      notices: ["ARTICLE_SENT_TO_MODEL_PROVIDER"],
    },
  ],
}
const summaryAnswer = (path, request) => ({
  request_id: request.request_id,
  entry_id: Number(path.match(/entries\/(\d+)/u)?.[1]),
  schema_version: "2",
  status: "complete",
  content_scope: "full",
  summary: SUMMARY_TEXT,
  summary_paragraph_ids: ["p1"],
  key_points: [{ text: "The first boat leaves before dawn.", paragraph_ids: ["p1"] }],
  limitations: [],
  facts: [],
  implications: [],
  action_points: [],
  open_questions: [],
  profile: request.profile,
  provenance: {
    content_origin: "ORIGINAL_MINIFLUX",
    content_fingerprint: "a".repeat(64),
    provider_id: "litellm",
    model_id: request.model_id,
    effective_model_id: "synthetic-s5-free",
    prompt_version: "editorial-summary-v2-profile-litellm",
    profile_version: "summary-profile-v1",
    fallback_used: false,
  },
})
// Records every AI request; on an AI build the catalog and the summary answer, otherwise each
// request is refused. Returns the paths of the summary requests only.
const recordAi = async (page, { answer = false } = {}) => {
  const summaryRequests = []
  await page.route("**/api/ai/**", (route) => {
    const path = new URL(route.request().url()).pathname
    if (answer && path.endsWith("/models")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(catalog),
      })
    }
    if (answer && path.endsWith("/summary")) {
      summaryRequests.push(path)
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(summaryAnswer(path, JSON.parse(route.request().postData()))),
      })
    }
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "unavailable" }),
    })
  })
  return summaryRequests
}

const pages = (page) => page.getByTestId("magazine-page")
const lead = (page) => page.getByTestId("magazine-lead").first()
const story = (page, id) => page.locator(`.mag-story[data-entry-id="${id}"]`)
const announcer = (page) => page.getByTestId("morning-announcer")
const toast = (page) => page.getByTestId("morning-undo-toast")
const nextButton = (page) => page.getByRole("button", { name: "Next page", exact: true }).first()
const previousButton = (page) =>
  page.getByRole("button", { name: "Previous page", exact: true }).first()
const chips = (page) => page.getByRole("group", { name: "Sections" })
const chip = (page, name) => chips(page).getByRole("button", { name: new RegExp(`^${name},`) })
const mutationsOf = async (mock, status) => {
  const mutations = await mock.mutations()
  return mutations.filter((mutation) => mutation.status === status)
}
const readMutations = (mock) => mutationsOf(mock, "read")
const unreadMutations = (mock) => mutationsOf(mock, "unread")
const countOf = async (mock, status) => {
  const mutations = await mutationsOf(mock, status)
  return mutations.length
}
// The ids of the first PUT with that status, sorted.
const idsOf = async (mock, status) => {
  const [first] = await mutationsOf(mock, status)
  return first.entryIds.toSorted((a, b) => a - b)
}
const starredIds = async (mock) => {
  const state = await mock.state()
  return state.starred
}
// 507 (the Gadgets folder) starts read in the dataset; the rest are the session's doing.
const sessionReadIds = async (mock) => {
  const read = await mock.readIds()
  return read.filter((id) => id !== 507).toSorted((a, b) => a - b)
}
const pageIds = (page) =>
  pages(page)
    .first()
    .evaluate((node) =>
      [...node.querySelectorAll(".mag-story")].map((element) => Number(element.dataset.entryId)),
    )
const expectPage = async (page, label) => {
  await expect(pages(page).first()).toHaveAttribute("aria-label", label)
}

// Everything on the page sits inside the page: no story outside the stage, no control outside its
// story, nothing below the footer, every headline a whole number of lines, controls at touch size.
const pageGeometry = (page) =>
  page.evaluate(() => {
    // eslint-disable-next-line unicorn/consistent-function-scoping -- runs inside page.evaluate
    const rect = (node) => node.getBoundingClientRect()
    const footerBottom = Math.max(
      ...[...document.querySelectorAll(".mag-footer")].map((footer) => rect(footer).bottom),
    )
    const stage = document.querySelector(".mag-stage")
    const stories = [...document.querySelectorAll(".mag-story")].map((node) => {
      const box = rect(node)
      const outside = [
        ...node.querySelectorAll(".mag-headline, .mag-eyebrow, .mag-star, .mag-lead-meta"),
      ]
        .filter((child) => {
          const childBox = rect(child)
          return (
            childBox.height > 0 &&
            (childBox.bottom > box.bottom + 0.5 ||
              childBox.right > box.right + 0.5 ||
              childBox.top < box.top - 0.5 ||
              childBox.left < box.left - 0.5)
          )
        })
        .map((child) => child.className)
      const headline = node.querySelector(".mag-headline")
      const style = getComputedStyle(headline)
      return {
        id: Number(node.dataset.entryId),
        top: box.top,
        bottom: box.bottom,
        right: box.right,
        outside,
        lines: rect(headline).height / Number.parseFloat(style.lineHeight),
        headlineFontSize: Number.parseFloat(style.fontSize),
      }
    })
    const below = [...document.querySelectorAll(".morning-edition *")]
      .filter((node) => {
        const box = rect(node)
        return box.width > 1 && box.height > 1 && box.bottom > footerBottom + 0.5
      })
      .map((node) => node.className)
    const targets = [
      ...document.querySelectorAll(".mag-turn-button, .mag-star, .mag-summarize"),
    ].map((node) => ({ name: node.getAttribute("aria-label"), ...rect(node).toJSON() }))
    const stageBox = rect(stage)
    return {
      viewport: { width: innerWidth, height: innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
      stage: { top: stageBox.top, bottom: stageBox.bottom, right: stageBox.right },
      stageScrolls: stage.scrollHeight > stage.clientHeight + 1,
      footerBottom,
      stories,
      below,
      targets,
      kind: document.querySelector(".mag-page").dataset.kind,
    }
  })

const parseRgb = (value) =>
  value
    .match(/[\d.]+/g)
    .slice(0, 3)
    .map(Number)
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (first, second) => {
  const [high, low] = [luminance(first), luminance(second)].toSorted((a, b) => b - a)
  return (high + 0.05) / (low + 0.05)
}

const settle = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(document.getAnimations().map((animation) => animation.finished))
  })

const postures = [
  { id: "951-light", viewport: INNER_LANDSCAPE, theme: "light", kind: "wide", slots: 5, total: 7 },
  { id: "951-dark", viewport: INNER_LANDSCAPE, theme: "dark", kind: "wide", slots: 5, total: 7 },
  { id: "678-dark", viewport: OUTER_LANDSCAPE, theme: "dark", kind: "short", slots: 4, total: 8 },
  { id: "466-dark", viewport: OUTER_PORTRAIT, theme: "dark", kind: "portrait", slots: 4, total: 7 },
]

for (const posture of postures) {
  test(`MAGAZINE-1-${posture.id}: a ${posture.kind} page of ${posture.slots} stories fits the screen, lead with its image, touch-size controls`, async ({
    mock,
    openApp,
  }) => {
    const { page, errors } = await openMagazine(openApp, mock, posture.viewport, {
      themeMode: posture.theme,
    })
    await expect(page.getByRole("heading", { name: "Catch up", exact: true })).toBeVisible()
    await expectPage(page, `Page 1 of ${posture.total}, Cities`)
    await expect(page.getByTestId("magazine-indicator").first()).toHaveText(
      `Cities · 1 / ${posture.total}`,
    )
    // Time-neutral: the view is read at any hour.
    await expect(page.locator(".morning-edition")).not.toContainText(
      /overnight|this morning|last night|tonight|Morning Edition/i,
    )
    // The lead is the first story with an image, and the card takes its colour from the image.
    await expect(lead(page)).toHaveAttribute("data-entry-id", "501")
    await expect(lead(page).locator(".mag-lead-media img")).toBeVisible()
    await expect(lead(page)).toHaveAttribute("data-tint-source", "image")
    expect(await pageIds(page)).toEqual(SECTIONS[11].slice(0, posture.slots))
    await settle(page)

    const geometry = await pageGeometry(page)
    expect(geometry.kind).toBe(posture.kind)
    expect(geometry.stories).toHaveLength(posture.slots)
    expect(geometry.stageScrolls, "no scrolling inside a page").toBe(false)
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.viewport.width)
    expect(geometry.below, "nothing below the page footer").toEqual([])
    expect(geometry.footerBottom).toBeLessThanOrEqual(geometry.viewport.height)
    for (const item of geometry.stories) {
      expect(item.outside, `story ${item.id} keeps its parts inside`).toEqual([])
      expect(item.top, `story ${item.id}`).toBeGreaterThanOrEqual(geometry.stage.top - 0.5)
      expect(item.bottom, `story ${item.id}`).toBeLessThanOrEqual(geometry.stage.bottom + 0.5)
      expect(item.right, `story ${item.id}`).toBeLessThanOrEqual(geometry.stage.right + 0.5)
      // Never clipped mid-line: the headline box holds a whole number of lines.
      const whole = Math.round(item.lines)
      expect(Math.abs(item.lines - whole), `story ${item.id} lines`).toBeLessThan(0.05)
      expect(whole, `story ${item.id} lines`).toBeGreaterThanOrEqual(1)
      expect(item.headlineFontSize, `story ${item.id} headline size`).toBeGreaterThanOrEqual(15)
    }
    for (const target of geometry.targets) {
      expect(target.width, target.name).toBeGreaterThanOrEqual(44)
      expect(target.height, target.name).toBeGreaterThanOrEqual(44)
    }
    // The lead's headline reads on its tint at ≥ 4.5:1.
    const colours = await lead(page).evaluate((node) => ({
      tint: getComputedStyle(node).backgroundColor,
      ink: getComputedStyle(node.querySelector(".mag-headline")).color,
    }))
    expect(contrast(parseRgb(colours.tint), parseRgb(colours.ink))).toBeGreaterThanOrEqual(4.5)

    if (SCREENSHOTS) {
      await page.screenshot({ path: `test-results/magazine/magazine-${posture.id}.png` })
    }
    expect(errors).toEqual([])
  })
}

const brokenImages = (page) =>
  page
    .locator("img")
    .evaluateAll((images) =>
      images
        .filter((image) => image.complete && image.naturalWidth === 0 && image.getAttribute("src"))
        .map((image) => image.getAttribute("src")),
    )

test("MAGAZINE-PHOTO-1: a lead photo that fails keeps its story's place and headline, and no broken image shows", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { viewport } = postures[0]
  const openCatchUp = async ({ prepare } = {}) => {
    const { context, page, errors } = await openApp({
      path: null,
      ...viewport,
      touch: true,
      settings: { markReadBy: "manually", themeMode: "dark" },
    })
    await prepare?.(context)
    await page.goto("/catch-up")
    await expect(lead(page)).toBeVisible()
    return { errors, page }
  }
  const healthy = await openCatchUp()
  const loaded = {
    headline: await lead(healthy.page).textContent(),
    ids: await pageIds(healthy.page),
  }
  await expect(lead(healthy.page)).toHaveAttribute("data-entry-id", "501")

  const failing = await openCatchUp({
    prepare: (context) => context.route(/\/img\//, (route) => route.abort()),
  })
  await expect(lead(failing.page)).toHaveAttribute("data-entry-id", "501")
  expect(await lead(failing.page).textContent()).toBe(loaded.headline)
  expect(await pageIds(failing.page)).toEqual(loaded.ids)
  // Settled: the photo has failed by now, and nothing broken shows.
  await settle(failing.page)
  expect(await lead(failing.page).textContent()).toBe(loaded.headline)
  expect(await brokenImages(failing.page)).toEqual([])
  expect(healthy.errors).toEqual([])
  expect(failing.errors).toEqual([])
})

test("MAGAZINE-2: the section chips are a table of contents; pages never mix sections", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine(openApp, mock, INNER_LANDSCAPE)
  await expect(chips(page).getByRole("button")).toHaveCount(4)
  await expect(chip(page, "All")).toHaveAccessibleName("All, 22 unread")
  await expect(chip(page, "Cities")).toHaveAccessibleName("Cities, 8 unread")
  await expect(chip(page, "Kitchen")).toHaveAccessibleName("Kitchen, 7 unread")
  await expect(chip(page, "Science Desk")).toHaveAccessibleName("Science Desk, 7 unread")
  // A folder with nothing unread has no section.
  await expect(chip(page, "Gadgets")).toHaveCount(0)
  await expect(chip(page, "Cities")).toHaveAttribute("aria-pressed", "true")

  await chip(page, "Kitchen").click()
  await expectPage(page, "Page 3 of 7, Kitchen")
  await expect(chip(page, "Kitchen")).toHaveAttribute("aria-pressed", "true")
  expect(await pageIds(page)).toEqual([502, 505, 509, 512, 515])

  await chip(page, "Science Desk").click()
  await expectPage(page, "Page 5 of 7, Science Desk")
  // 503 is first but has no image: 506 leads. Its headline is long, so the page holds two more
  // stories and not four.
  await expect(lead(page)).toHaveAttribute("data-entry-id", "506")
  expect(await pageIds(page)).toEqual([506, 503, 510])

  // Every page holds one section only (walking back never marks anything).
  for (let index = 6; index <= 7; index += 1) {
    await page.keyboard.press("j")
    await expectPage(page, `Page ${index} of 7, Science Desk`)
  }
  // 516 is first but has no image: 519 leads, 516 follows as a secondary.
  await expect(lead(page)).toHaveAttribute("data-entry-id", "519")
  expect(await pageIds(page)).toEqual([519, 516, 522])
  for (let index = 7; index >= 1; index -= 1) {
    await expectPage(page, `Page ${index} of 7, ${SECTION_NAMES[index - 1]}`)
    const ids = await pageIds(page)
    expect(new Set(ids.map((id) => SECTION_OF.get(id))).size, `page ${index}`).toBe(1)
    if (index > 1) {
      await page.keyboard.press("k")
    }
  }
  await chip(page, "Kitchen").click()
  await chip(page, "All").click()
  await expectPage(page, "Page 1 of 7, Cities")
  // Jumping is not turning: only the turns forward (page 5 → 7) marked anything.
  await expect.poll(() => countOf(mock, "read")).toBe(2)
  await page.waitForTimeout(300)
  const marked = await readMutations(mock)
  expect(marked).toHaveLength(2)
  expect(marked.flatMap(({ entryIds }) => entryIds).toSorted()).toEqual([503, 506, 510, 513])
})

test("MAGAZINE-3: turning forward sends ONE PUT with the page's unread, unstarred stories; back sends none", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine(openApp, mock, INNER_LANDSCAPE, { themeMode: "dark" })
  // Later on 504: it stays unread and out of the turn.
  const later = story(page, 504).getByRole("button", { name: "Save" })
  await later.click()
  await expect(later).toHaveAttribute("aria-pressed", "true")
  await expect.poll(() => starredIds(mock)).toContain(504)

  await nextButton(page).click()
  await expectPage(page, "Page 2 of 7, Cities")
  await expect.poll(() => countOf(mock, "read")).toBe(1)
  const [mutation] = await readMutations(mock)
  expect(mutation.entryIds.toSorted()).toEqual([501, 508, 511, 514])
  await expect(toast(page)).toContainText("4 marked read")
  await expect(announcer(page)).toHaveText("Page 2 of 7, Cities. 4 marked read.")
  if (SCREENSHOTS) {
    await settle(page)
    await page.screenshot({ path: "test-results/magazine/magazine-undo-toast-dark.png" })
  }

  // Back: nothing is marked; the read stories keep their place, dimmed, and 504 is still unread.
  await previousButton(page).click()
  await expectPage(page, "Page 1 of 7, Cities")
  await expect(announcer(page)).toHaveText("Page 1 of 7, Cities.")
  expect(await pageIds(page)).toEqual([501, 504, 508, 511, 514])
  for (const id of [501, 508, 511, 514]) {
    await expect(story(page, id)).toHaveAttribute("data-read", "true")
    await expect(story(page, id).locator(".mag-read-tag")).toHaveText("Read")
  }
  await expect(story(page, 504)).not.toHaveAttribute("data-read", "true")
  await page.waitForTimeout(300)
  expect(await readMutations(mock)).toHaveLength(1)
  expect(await sessionReadIds(mock)).toEqual([501, 508, 511, 514])
})

test("MAGAZINE-4: Undo restores the turn in one PUT and returns to that page", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine(openApp, mock, INNER_LANDSCAPE)
  await nextButton(page).click()
  await expectPage(page, "Page 2 of 7, Cities")
  await nextButton(page).click()
  await expectPage(page, "Page 3 of 7, Kitchen")
  await expect.poll(() => countOf(mock, "read")).toBe(2)
  await expect(toast(page)).toContainText("3 marked read")

  await toast(page).getByRole("button", { name: "Undo" }).click()
  await expectPage(page, "Page 2 of 7, Cities")
  await expect(toast(page)).toBeHidden()
  await expect.poll(() => countOf(mock, "unread")).toBe(1)
  expect(await idsOf(mock, "unread")).toEqual([517, 520, 523])
  await expect.poll(() => sessionReadIds(mock)).toEqual([501, 504, 508, 511, 514])
  await expect(announcer(page)).toHaveText("Page 2 of 7, Cities. 3 stories back to unread.")
  for (const id of [517, 520, 523]) {
    await expect(story(page, id)).not.toHaveAttribute("data-read", "true")
  }
  // Nothing left to undo: Z does nothing more.
  await page.keyboard.press("z")
  await page.waitForTimeout(300)
  expect(await unreadMutations(mock)).toHaveLength(1)
})

test("MAGAZINE-5: when Miniflux refuses the turn, the stories stay unread and the page stays put", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine(openApp, mock, INNER_LANDSCAPE)
  await mock.fault("status-mutation", "500")
  await nextButton(page).click()
  await expectPage(page, "Page 2 of 7, Cities")
  await expect
    .poll(async () => {
      const mutations = await mock.mutations()
      return mutations.at(-1)?.outcome
    })
    .toBe("rejected")
  await expect(page.locator(".arco-message")).toContainText("Couldn't mark this page as read")
  await expect(toast(page)).toBeHidden()
  await expectPage(page, "Page 2 of 7, Cities")
  expect(await sessionReadIds(mock)).toEqual([])
  await previousButton(page).click()
  for (const id of SECTIONS[11].slice(0, 5)) {
    await expect(story(page, id)).not.toHaveAttribute("data-read", "true")
  }
})

test("MAGAZINE-6: keys, swipes and the aria-live announcement; reduced motion crossfades", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine(openApp, mock, INNER_LANDSCAPE)
  const turn = page.locator(".mag-turn").first()
  for (const [index, key] of ["ArrowRight", "j", "PageDown"].entries()) {
    await page.keyboard.press(key)
    await expectPage(page, `Page ${index + 2} of 7, ${SECTION_NAMES[index + 1]}`)
  }
  await expect(turn).toHaveAttribute("data-turn", "forward")
  await expect(announcer(page)).toHaveText("Page 4 of 7, Kitchen. 5 marked read.")
  for (const [index, key] of ["ArrowLeft", "k", "PageUp"].entries()) {
    await page.keyboard.press(key)
    await expectPage(page, `Page ${3 - index} of 7, ${SECTION_NAMES[2 - index]}`)
  }
  await expect(turn).toHaveAttribute("data-turn", "back")
  await expect.poll(() => countOf(mock, "read")).toBe(3)

  // A horizontal swipe turns the page (right to left: forward); it does not open the story.
  const drag = async (dx) => {
    const box = await page.locator(".mag-stage").first().boundingBox()
    const y = box.y + box.height * 0.3
    const x = box.x + box.width / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx / 2, y, { steps: 4 })
    await page.mouse.move(x + dx, y, { steps: 4 })
    await page.mouse.up()
  }
  await drag(-200)
  await expectPage(page, "Page 2 of 7, Cities")
  await drag(200)
  await expectPage(page, "Page 1 of 7, Cities")
  await expect(page).toHaveURL(/\/catch-up$/)

  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.keyboard.press("ArrowRight")
  await expectPage(page, "Page 2 of 7, Cities")
  await expect(turn).toHaveAttribute("data-turn", "fade")
  expect(await turn.evaluate((node) => getComputedStyle(node).animationName)).toBe("mag-fade")
})

test("MAGAZINE-7: the last page is followed by the caught-up page with the session's tally", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine(openApp, mock, INNER_LANDSCAPE, { themeMode: "dark" })
  await story(page, 501).getByRole("button", { name: "Save" }).click()
  await expect.poll(() => starredIds(mock)).toContain(501)
  for (let index = 1; index <= 7; index += 1) {
    await expectPage(page, `Page ${index} of 7, ${SECTION_NAMES[index - 1]}`)
    await nextButton(page).click()
  }
  const caughtUp = page.getByTestId("morning-caught-up")
  await expect(caughtUp.getByRole("heading", { name: "You're caught up" })).toBeVisible()
  await expect(caughtUp).toContainText("21 stories marked read · 1 saved")
  await expect(nextButton(page)).toBeDisabled()
  await expect(announcer(page)).toHaveText("You're caught up. 3 marked read.")
  // One PUT per turn, and the saved story was never in one.
  await expect.poll(() => countOf(mock, "read")).toBe(7)
  const turns = await readMutations(mock)
  expect(turns.flatMap(({ entryIds }) => entryIds)).not.toContain(501)
  if (SCREENSHOTS) {
    await settle(page)
    await page.screenshot({ path: "test-results/magazine/magazine-caught-up-dark.png" })
  }

  await caughtUp.getByRole("button", { name: "Open Saved list" }).click()
  await expect(page).toHaveURL(/\/starred$/)
})

test("MAGAZINE-8: nothing unread opens straight on the caught-up page", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  await mock.fault("entries", "empty")
  const { page } = await openApp({ path: "/catch-up", ...OUTER_PORTRAIT, touch: true })
  const caughtUp = page.getByTestId("morning-caught-up")
  await expect(caughtUp.getByRole("heading", { name: "You're caught up" })).toBeVisible()
  await expect(caughtUp).toContainText("Nothing new right now")
  await expect(page.getByRole("button", { name: "Next page" })).toHaveCount(0)
  await caughtUp.getByRole("button", { name: "Done" }).click()
  await expect(page).toHaveURL(/\/$/)
})

test("MAGAZINE-9: a story opens in the reader; back returns to the same page, the story read", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine(openApp, mock, OUTER_PORTRAIT)
  await nextButton(page).click()
  await nextButton(page).click()
  await expectPage(page, "Page 3 of 7, Kitchen")
  const before = await countOf(mock, "read")
  await page.getByRole("link", { name: "Five pantry staples that keep for a whole season" }).click()
  await expect(page).toHaveURL(/\/catch-up\/entry\/505$/)
  await expect(page.locator(".article-title, .article-header h1").first()).toContainText(
    "Five pantry staples",
  )
  await expect.poll(() => mock.readIds()).toContain(505)

  await page.keyboard.press("Escape")
  await expect(page).toHaveURL(/\/catch-up$/)
  await expectPage(page, "Page 3 of 7, Kitchen")
  await expect(story(page, 505)).toHaveAttribute("data-read", "true")
  // Opening is not turning: only the opened story was marked.
  const after = await readMutations(mock)
  expect(after.slice(before).map(({ entryIds }) => entryIds)).toEqual([[505]])
})

test("MAGAZINE-10: hold a story for its summary; S summarizes the lead; without AI the card's hold does nothing", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await openMagazine(
    openApp,
    mock,
    INNER_LANDSCAPE,
    {},
    { provisionedApiKey: true },
  )
  // No AI request leaves the test: each one is recorded and refused.
  const aiRequests = []
  await page.route("**/api/ai/**", (route) => {
    aiRequests.push(new URL(route.request().url()).pathname)
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "unavailable" }),
    })
  })
  const sheet = page.getByRole("dialog", { name: "Summary" })
  const box = await story(page, 508).locator(".mag-headline").boundingBox()
  // A real finger: its release taps what is under it by then, the sheet's backdrop.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  })
  await page.waitForTimeout(700)
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  if (!AI_BUILD) {
    // AI off in this build: a card's hold exists only while its story can be summarized (the
    // reader's rule, isReaderHoldEnabled) — no sheet, no request; the tap just opens the story.
    await expect(sheet).toHaveCount(0)
    await page.waitForTimeout(400)
    expect(aiRequests).toEqual([])
    expect(errors).toEqual([])
    return
  }
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText("The ferry timetable that nobody has changed in forty years")
  await expect(sheet.locator(".summary-sheet__summary")).toHaveAttribute("data-engine", "server")
  await expect(sheet.getByText("Summary · NewsFlux", { exact: true })).toHaveCount(0)
  await expect(sheet).not.toContainText(/Apple Intelligence|on-device/i)
  // The hold was the tap: the request went out at once.
  await expect.poll(() => aiRequests.length).toBeGreaterThan(0)
  // The hold did not open the story.
  await expect(page).toHaveURL(/\/catch-up$/)
  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()

  await page.keyboard.press("s")
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText("Canal boats carry the early shift")
  await sheet.getByRole("button", { name: "Save" }).click()
  await expect(sheet).toBeHidden()
  await expect.poll(() => starredIds(mock)).toContain(501)
  await expect(story(page, 501).getByRole("button", { name: "Save" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  // The lead's Summarize button opens the same sheet.
  await lead(page).getByRole("button", { name: "Summarize" }).click()
  await expect(sheet).toBeVisible()
  await expect(sheet.locator(".summary-sheet__summary")).toHaveAttribute("data-engine", "server")
  await expect(sheet.getByText("Summary · NewsFlux", { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

test("MAGAZINE-14: the card's Summarize and S open the sheet and the summary arrives — exactly one summary request", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page, errors } = await openApp({
    path: "/catch-up",
    ...INNER_LANDSCAPE,
    touch: true,
    provisionedApiKey: true,
    settings: { markReadBy: "manually" },
  })
  // On an AI build the catalog and the summary answer; the summary requests are counted.
  const summaryRequests = await recordAi(page, { answer: AI_BUILD })
  await expect(lead(page)).toBeVisible()
  const sheet = page.getByRole("dialog", { name: "Summary" })
  if (!AI_BUILD) {
    // AI off in this build: the sheet opens, but nothing is sent and no summary is offered.
    await lead(page).getByRole("button", { name: "Summarize" }).click()
    await expect(sheet).toBeVisible()
    await expect(sheet).toContainText("Summaries aren't set up for this account.")
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    await page.keyboard.press("s")
    await expect(sheet).toBeVisible()
    await expect(sheet).toContainText("Canal boats carry the early shift")
    expect(summaryRequests).toEqual([])
    expect(errors).toEqual([])
    return
  }

  // By the lead's Summarize button: the tap is the consent, the request goes out at once and the
  // summary text arrives in the sheet — exactly one summary request.
  expect(summaryRequests).toEqual([])
  await lead(page).getByRole("button", { name: "Summarize" }).click()
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText(SUMMARY_TEXT)
  expect(summaryRequests).toEqual(["/api/ai/v1/entries/501/summary"])
  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()

  // By S: the same summary at once, without a second request.
  await page.keyboard.press("s")
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText(SUMMARY_TEXT)
  expect(summaryRequests).toEqual(["/api/ai/v1/entries/501/summary"])
  expect(errors).toEqual([])
})

test("MAGAZINE-11: the open book shows a spread, one page per segment, and turns two at a time", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page, errors } = await openApp({
    path: "",
    ...INNER_LANDSCAPE,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "dark" },
  })
  // The book posture: two 467px segments beside a 16px vertical hinge.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 951,
    height: 669,
    deviceScaleFactor: 2,
    mobile: true,
    displayFeature: { orientation: "vertical", offset: 467, maskLength: 16 },
  })
  await page.goto("/catch-up")
  await expect(pages(page)).toHaveCount(2)
  await expect(pages(page).nth(0)).toHaveAttribute("aria-label", "Page 1 of 6, Cities")
  await expect(pages(page).nth(1)).toHaveAttribute("aria-label", "Page 2 of 6, Cities")
  // No desk toggle on a spread.
  await expect(page.getByRole("button", { name: "Desk mode" })).toHaveCount(0)

  const boxes = await pages(page).evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().toJSON()),
  )
  expect(boxes[0].left).toBeGreaterThanOrEqual(0)
  expect(boxes[0].right).toBeLessThanOrEqual(467)
  expect(boxes[1].left).toBeGreaterThanOrEqual(483)
  expect(boxes[1].right).toBeLessThanOrEqual(951)
  const interactiveInHinge = await page.evaluate(() => {
    const found = []
    for (let x = 468; x < 483; x += 2) {
      for (let y = 2; y < innerHeight; y += 16) {
        const hit = document
          .elementFromPoint(x, y)
          ?.closest("a, button, input, select, textarea, [tabindex], [role='button']")
        if (hit) {
          found.push(`${x},${y}:${hit.tagName}`)
        }
      }
    }
    return found
  })
  expect(interactiveInHinge).toEqual([])
  if (SCREENSHOTS) {
    await settle(page)
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" })
    writeFileSync("test-results/magazine/magazine-spread-dark.png", Buffer.from(data, "base64"))
  }

  await nextButton(page).click()
  await expect(pages(page).nth(0)).toHaveAttribute("aria-label", "Page 3 of 6, Kitchen")
  await expect(pages(page).nth(1)).toHaveAttribute("aria-label", "Page 4 of 6, Kitchen")
  await expect.poll(() => countOf(mock, "read")).toBe(1)
  expect(await idsOf(mock, "read")).toEqual(SECTIONS[11])
  await expect(toast(page)).toContainText("8 marked read")

  await previousButton(page).click()
  await expect(pages(page).nth(0)).toHaveAttribute("aria-label", "Page 1 of 6, Cities")
  await page.waitForTimeout(300)
  expect(await readMutations(mock)).toHaveLength(1)
  expect(errors).toEqual([])
})

test("MAGAZINE-12: on the outer screen every rail destination and Settings fit, at touch size", async ({
  mock,
  openApp,
}) => {
  const { page } = await openMagazine(openApp, mock, OUTER_LANDSCAPE)
  const rail = page.getByTestId("medium-navigation-rail")
  await expect(rail.getByRole("link", { name: "Catch up" })).toHaveAttribute("aria-current", "page")
  const items = await rail.evaluate((node) =>
    [...node.querySelectorAll(".medium-navigation-item")].map((item) => {
      const box = item.getBoundingClientRect()
      return {
        name: item.getAttribute("aria-label"),
        top: box.top,
        bottom: box.bottom,
        width: box.width,
        height: box.height,
      }
    }),
  )
  // Seven destinations in the default build; the Discover entry makes eight in the build with Discover.
  expect(items.length).toBe(8)
  expect(items.at(-1).name).toBe("Settings")
  for (const item of items) {
    expect(item.top, item.name).toBeGreaterThanOrEqual(0)
    expect(item.bottom, item.name).toBeLessThanOrEqual(OUTER_LANDSCAPE.height)
    expect(item.height, item.name).toBeGreaterThanOrEqual(44)
    expect(item.width, item.name).toBeGreaterThanOrEqual(44)
  }
  // No two destinations overlap.
  for (const [index, item] of items.slice(1).entries()) {
    expect(item.top, item.name).toBeGreaterThanOrEqual(items[index].bottom - 0.5)
  }
})

// fallbackTint(21) in src/utils/card-tint.js: the colour story 501's card has if sampling never runs.
const FEED_21_FALLBACK_TINT = "#002d32"

for (const viewport of [INNER_LANDSCAPE, OUTER_LANDSCAPE]) {
  test(`MAGAZINE-13-${viewport.width}: the lead's photo fills its column, melts into the tint and gives the card its colour`, async ({
    mock,
    openApp,
  }) => {
    const { page } = await openMagazine(openApp, mock, viewport)
    await expect(lead(page)).toHaveAttribute("data-tint-source", "image")
    await page.waitForFunction(
      () => document.querySelector(".mag-lead-media img")?.complete === true,
    )
    const result = await lead(page).evaluate((card) => {
      const media = card.querySelector(".mag-lead-media")
      const image = media.querySelector("img")
      // eslint-disable-next-line unicorn/consistent-function-scoping -- runs inside evaluate
      const box = (node) => {
        const { top, right, bottom, left } = node.getBoundingClientRect()
        return { top, right, bottom, left }
      }
      const overlay = getComputedStyle(media, "::after")
      return {
        src: image.currentSrc,
        objectFit: getComputedStyle(image).objectFit,
        image: box(image),
        media: box(media),
        body: box(card.querySelector(".mag-lead-body")),
        overlay: { right: overlay.right, background: overlay.backgroundImage },
        tint: card.style.getPropertyValue("--card-tint").trim().toLowerCase(),
      }
    })
    expect(result.src).toMatch(/\/img\/501\.png/)
    expect(result.objectFit).toBe("cover")
    for (const side of ["top", "right", "bottom", "left"]) {
      expect(Math.abs(result.image[side] - result.media[side]), side).toBeLessThanOrEqual(1)
    }
    expect(result.overlay.right).toBe("0px")
    expect(result.overlay.background).toContain("linear-gradient")
    expect(result.body.left).toBeGreaterThanOrEqual(result.media.right - 1)
    expect(result.tint).toMatch(/^#[0-9a-f]{6}$/)
    expect(result.tint).not.toBe(FEED_21_FALLBACK_TINT)
    // The eyebrow keeps the source in small caps and the age in plain words.
    const eyebrow = lead(page).locator(".mag-eyebrow")
    await expect(eyebrow).toHaveText("Morning Lantern · 9 hours ago")
    const styles = await eyebrow.evaluate((node) => ({
      source: getComputedStyle(node.querySelector(".mag-source")).textTransform,
      age: getComputedStyle(node.querySelector("time")).textTransform,
    }))
    expect(styles).toEqual({ source: "uppercase", age: "none" })
  })
}

test("CATCH-UP-REDIRECT-1: the old /morning address moves to /catch-up in place", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page, errors } = await openApp({
    path: "/all",
    ...INNER_LANDSCAPE,
    touch: true,
    settings: { markReadBy: "manually" },
  })
  await expect(page).toHaveURL(/\/all$/)

  // A bookmark keeps its query and hash, and replaces itself: Back skips the old address.
  await page.goto("/morning?from=bookmark#queue")
  await expect(page).toHaveURL(/\/catch-up\?from=bookmark#queue$/)
  await expect(lead(page)).toHaveAttribute("data-entry-id", "501")
  await page.goBack()
  await expect(page).toHaveURL(/\/all$/)

  // An old reader link opens the same story under /catch-up.
  await page.goto("/morning/entry/502")
  await expect(page).toHaveURL(/\/catch-up\/entry\/502$/)
  await expect(page.locator(".article-title")).toBeVisible()
  expect(errors).toEqual([])
})

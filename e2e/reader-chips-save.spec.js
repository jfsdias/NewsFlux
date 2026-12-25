import process from "node:process"

import { hitExtent } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * READER-CHIPS: the source and folder chips under the headline, the labelled Save pill at the
 * trailing end of the bottom bar and the fade behind it (DESIGN.md, the reader). Story 501 of the
 * invented "morning" dataset. Summarize is on the bar only in a build with AI on
 * (VITE_ARTICLE_INTELLIGENCE_ENABLED=1, with a provisioned key); the scenarios assert what each
 * build shows, so every ID runs and passes in both.
 */

const AI_BUILD = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
const PHONE = { width: 420, height: 912 }
// The synthetic fold is the iPhone Duo's alone: an iPhone user agent on the Duo's screen.
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1"
const BOOK = { width: 951, height: 669, userAgent: IPHONE_UA }
const HINGE = { start: 467, end: 483 }
const MIN_TARGET = 44
const TITLE = "Canal boats carry the early shift across the old harbour"
const LONG_SOURCE =
  "International Consortium for Very Long Newsletter Names and Extended Source Titles Bureau"
const LONG_FOLDER = "Harbourfrontneighbourhoodcorrespondencearchive and other long matters"
// WebKit alone reports this on every load of the app; the observers settle on the next frame.
const WEBKIT_RESIZE_OBSERVER_LOOP = "ResizeObserver loop completed with undelivered notifications."

const chip = (page, kind) => page.getByTestId(`reader-${kind}-chip`)
const rail = (page) => page.getByTestId("reader-rail")
const fade = (page) => page.locator(".reader-bar-fade")
const scroller = (page) =>
  page
    .locator(
      ".article-container .adaptive-scroll-area-native, .article-container .simplebar-content-wrapper",
    )
    .first()

const expectStory = async (page) => {
  await expect(page.locator(".article-title")).toContainText(TITLE)
  await expect(page.locator(".article-body p").first()).toBeVisible()
}

const open = async (
  openApp,
  mock,
  { path = "/all/entry/501", settings = {}, before, ...options } = {},
) => {
  await mock.dataset("morning")
  const opened = await openApp({
    path: null,
    touch: true,
    provisionedApiKey: AI_BUILD,
    settings: { markReadBy: "manually", ...settings },
    ...PHONE,
    ...options,
  })
  await before?.(opened.page)
  await opened.page.goto(path)
  await expectStory(opened.page)
  return opened
}

const appErrors = (errors) => errors.filter((message) => message !== WEBKIT_RESIZE_OBSERVER_LOOP)

// Gives the story's source and folder names no line of a phone can hold.
const renameAll = (value) => {
  if (Array.isArray(value)) {
    for (const item of value) {
      renameAll(item)
    }
    return
  }
  if (!value || typeof value !== "object") {
    return
  }
  if ("feed_url" in value) {
    value.title = LONG_SOURCE
  }
  if (value.category) {
    value.category.title = LONG_FOLDER
  }
  for (const item of Object.values(value)) {
    renameAll(item)
  }
}

const useLongNames = (page) =>
  page.route(/\/v1\/(feeds|entries|categories)/u, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    renameAll(body)
    await route.fulfill({ response, json: body })
  })

// Each chip's 44px target, and that no chip's target takes a point of the other's.
const expectChipTargets = async (page) => {
  for (const kind of ["source", "folder"]) {
    const { hit } = await hitExtent(chip(page, kind))
    expect(hit.height, `${kind} target height`).toBeGreaterThanOrEqual(MIN_TARGET)
    expect(hit.width, `${kind} target width`).toBeGreaterThanOrEqual(MIN_TARGET)
  }
  const [source, folder] = await Promise.all(
    ["source", "folder"].map((kind) => chip(page, kind).boundingBox()),
  )
  // The target reaches 5px above and below a chip and no further than its sides.
  const apartAcross = source.x + source.width <= folder.x || folder.x + folder.width <= source.x
  const apartDown = source.y + source.height + 10 <= folder.y + 0.5
  expect(apartAcross || apartDown, JSON.stringify({ source, folder })).toBe(true)
}

const measureBar = (page) =>
  rail(page).evaluate((bar) => {
    const style = getComputedStyle(bar)
    const inner =
      bar.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    const box = bar.getBoundingClientRect()
    return {
      inner,
      overflow: bar.scrollWidth - bar.clientWidth,
      left: box.left,
      right: box.right,
      buttons: [...bar.querySelectorAll("button")].map((button) => {
        const rect = button.getBoundingClientRect()
        return {
          action: button.dataset.action,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
          text: button.textContent.trim(),
          cut: button.scrollWidth - button.clientWidth,
        }
      }),
    }
  })

const expectBarFits = async (page, label) => {
  await expect(rail(page)).toHaveCSS("opacity", "1")
  const lastText = async () => {
    const { buttons } = await measureBar(page)
    return buttons.at(-1).text
  }
  await expect.poll(lastText).toBe(label)
  const bar = await measureBar(page)
  expect(bar.overflow, JSON.stringify(bar)).toBeLessThanOrEqual(0)
  for (const [index, button] of bar.buttons.entries()) {
    const about = `${button.action} ${JSON.stringify(bar)}`
    expect(button.width, about).toBeGreaterThanOrEqual(MIN_TARGET - 0.01)
    expect(button.height, about).toBeGreaterThanOrEqual(MIN_TARGET - 0.01)
    expect(button.cut, about).toBeLessThanOrEqual(0)
    expect(button.left, about).toBeGreaterThanOrEqual(
      (index === 0 ? bar.left : bar.buttons[index - 1].right) - 0.5,
    )
    expect(button.right, about).toBeLessThanOrEqual(bar.right + 0.5)
  }
  const actions = bar.buttons.map((button) => button.action)
  expect(actions[0]).toBe("next")
  expect(actions.at(-1)).toBe("star")
  expect(actions).toEqual(expect.arrayContaining(["text", "more"]))
  return actions
}

test("READER-CHIPS-1: the source chip opens the source's list and the folder chip the folder's", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock)
  await expect(chip(page, "source")).toContainText("Morning Lantern")
  await expect(chip(page, "folder")).toContainText("Cities")
  await expect(page.locator(".article-meta-line")).not.toContainText("Morning Lantern")
  await expect(page.locator(".article-meta-line")).toContainText("Desk")

  await chip(page, "source").tap()
  await expect(page).toHaveURL(/\/feed\/21$/)

  await page.goto("/all/entry/501")
  await expectStory(page)
  await expect(chip(page, "folder")).toHaveAttribute("href", "/category/11")
  await chip(page, "folder").focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/category\/11$/)
  expect(errors).toEqual([])
})

test("READER-CHIPS-2: long names wrap inside their chips, with 44px targets that stay apart", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock, {
    width: 416,
    height: 657,
    before: useLongNames,
  })
  await expect(chip(page, "source")).toContainText(LONG_SOURCE)
  await expect(chip(page, "folder")).toContainText(LONG_FOLDER)
  for (const selector of [".article-source-name", ".article-chip__name"]) {
    const name = await page.locator(`.article-chips ${selector}`).evaluate((node) => ({
      overflow: getComputedStyle(node).textOverflow,
      cut: node.scrollWidth - node.clientWidth,
      height: node.getBoundingClientRect().height,
    }))
    expect(name.overflow, selector).not.toBe("ellipsis")
    expect(name.cut, selector).toBeLessThanOrEqual(0)
    expect(name.height, `${selector} wrapped`).toBeGreaterThan(30)
  }
  for (const kind of ["source", "folder"]) {
    const sizes = await chip(page, kind).evaluate((node) => ({
      cut: node.scrollWidth - node.clientWidth,
      right: node.getBoundingClientRect().right,
    }))
    // The hit area's 1px past the padding counts in scrollWidth.
    expect(sizes.cut, kind).toBeLessThanOrEqual(1)
    expect(sizes.right, kind).toBeLessThanOrEqual(416)
  }
  await expectChipTargets(page)
  expect(errors).toEqual([])
})

test("READER-CHIPS-3: the classic reader has the same chips", async ({ mock, openApp }) => {
  const { page, errors } = await open(openApp, mock, { settings: { immersiveReader: false } })
  await expect(page.locator(".article-content--immersive")).toHaveCount(0)
  await expect(chip(page, "source")).toHaveAttribute("href", "/feed/21")
  await expect(chip(page, "folder")).toHaveAttribute("href", "/category/11")
  await expectChipTargets(page)
  await expect(fade(page)).toHaveCount(0)
  await expect(page.locator(".reader-pill")).toHaveCount(0)
  await chip(page, "folder").tap()
  await expect(page).toHaveURL(/\/category\/11$/)
  expect(errors).toEqual([])
})

test("READER-CHIPS-4: a tap on the pill saves the story and changes its label", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock)
  const save = rail(page).locator('button[data-action="star"]')
  await expect(save).toHaveAccessibleName("Save")
  await expect(save).toHaveText("Save")
  await expect(save).toHaveAttribute("aria-pressed", "false")
  const before = await save.boundingBox()

  await save.tap()
  await expect(save).toHaveText("Saved")
  await expect(save).toHaveAccessibleName("Remove from Saved")
  await expect(save).toHaveAttribute("aria-pressed", "true")
  // The room is the longer label's, so nothing moves under the finger.
  // Polled: for an instant the pill is still a little smaller, pressed by the finger.
  await expect
    .poll(async () => {
      const after = await save.boundingBox()
      return Math.abs(after.width - before.width)
    })
    .toBeLessThan(0.5)
  await expect(save.locator(".arco-icon")).toHaveCSS("color", "rgb(255, 200, 87)")
  expect(errors).toEqual([])
})

for (const size of [
  { id: "416", width: 416, height: 657 },
  { id: "420", width: 420, height: 912 },
  { id: "466", width: 466, height: 678 },
  { id: "951", ...BOOK },
]) {
  const engine = size.id === "951" ? " @webkit" : ""
  test(`READER-CHIPS-5-${size.id}: the bar with the Save pill fits, in English and Portuguese${engine}`, async ({
    mock,
    openApp,
  }) => {
    for (const [language, label] of [
      ["en-US", "Save"],
      ["pt-BR", "Salvar"],
    ]) {
      const { page, errors } = await open(openApp, mock, {
        width: size.width,
        height: size.height,
        userAgent: size.userAgent,
        settings: { language },
      })
      const actions = await expectBarFits(page, label)
      if (size.id === "420" && language === "en-US") {
        expect(actions).toEqual([
          "next",
          "status",
          "fetch",
          ...(AI_BUILD ? ["summarize"] : []),
          "text",
          "open",
          "more",
          "star",
        ])
      }
      if (size.id === "951") {
        // The open Duo: the bar is on the story's page, the right one.
        const { left } = await measureBar(page)
        expect(left).toBeGreaterThanOrEqual(HINGE.end)
      }
      expect(appErrors(errors)).toEqual([])
    }
  })
}

test("READER-CHIPS-6: the fade comes and goes with the bar and leaves the story's end clear", async ({
  mock,
  openApp,
}) => {
  const { page, errors } = await open(openApp, mock, { width: 420, height: 560 })
  await expect(fade(page)).toHaveCSS("opacity", "1")
  await expect(fade(page)).toHaveCSS("pointer-events", "none")
  const [reader, box] = await Promise.all([
    page.locator(".article-content").boundingBox(),
    fade(page).boundingBox(),
  ])
  expect(box.width).toBeCloseTo(reader.width, 0)
  expect(box.y + box.height).toBeCloseTo(reader.y + reader.height, 0)
  expect(box.height).toBeCloseTo(96, 0)

  for (let step = 0; step < 6; step += 1) {
    await scroller(page).evaluate((element) => {
      element.scrollTop += 60
    })
    await page.waitForTimeout(40)
  }
  await expect(rail(page)).toHaveCSS("opacity", "0")
  await expect(fade(page)).toHaveCSS("opacity", "0")

  await scroller(page).evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expect(page.locator(".article-end__done")).toBeInViewport({ ratio: 1 })
  await expect(rail(page)).toHaveCSS("opacity", "0")
  await expect(fade(page)).toHaveCSS("opacity", "0")
  expect(appErrors(errors)).toEqual([])
})

// Everything under the headline that is read or tapped, against the crease. The meta line's first
// separator is left out: it lies in the clipped zone and is never drawn.
const crossingTheHinge = (page) =>
  page.evaluate(
    ({ start, end }) =>
      [...document.querySelectorAll(".article-chip, .article-chip *, .article-meta-text")]
        .filter((node) => {
          const { left, right, width } = node.getBoundingClientRect()
          return width > 0 && left < end && right > start
        })
        .map((node) => node.textContent.trim() || node.getAttribute("class")),
    HINGE,
  )

test("READER-CHIPS-7: [touch] on the open Duo no chip touches the crease, docked or full width @webkit", async ({
  mock,
  openApp,
}) => {
  for (const [path, before] of [
    ["/all/entry/501", undefined],
    ["/all/entry/501", useLongNames],
    ["/catch-up/entry/501", undefined],
    ["/catch-up/entry/501", useLongNames],
  ]) {
    const { page, errors } = await open(openApp, mock, { path, before, ...BOOK })
    await expect(chip(page, "folder")).toBeVisible()
    await expect.poll(() => crossingTheHinge(page)).toEqual([])
    expect(appErrors(errors)).toEqual([])
  }
})

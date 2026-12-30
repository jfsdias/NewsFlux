import { mkdir, readFile, writeFile } from "node:fs/promises"
import process from "node:process"

import { hitExtent } from "./support/app.js"
import { box, IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"

const DEVICES = [
  { name: "iphone-air", width: 420, height: 912, insets: { bottom: 34 } },
  { name: "iphone-duo-closed", width: 466, height: 678, insets: { right: 84 } },
  {
    name: "iphone-duo-open",
    width: 951,
    height: 669,
    insets: { right: 84, bottom: 34 },
    fold: 475,
  },
  { name: "zfold8-closed", width: 475, height: 751, insets: {} },
  { name: "zfold8-open", width: 933, height: 704, insets: {}, fold: 466 },
]

const cameras = new WeakMap()

const openDevice = async (openApp, device, options = {}) => {
  const { context, page } = await openApp({
    path: null,
    width: device.width,
    height: device.height,
    touch: true,
    ...(device.name.startsWith("iphone") ? { userAgent: IPHONE_UA } : {}),
    ...options,
    settings: { markReadBy: "manually", themeMode: "dark", ...options.settings },
  })
  const cdp = await context.newCDPSession(page)
  cameras.set(page, cdp)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: device.insets })
  if (device.fold) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: device.width,
      height: device.height,
      deviceScaleFactor: 2,
      mobile: true,
      displayFeature: { orientation: "vertical", offset: device.fold - 8, maskLength: 16 },
    })
  }
  return page
}

// Not page.screenshot: it sets the screen's size again and drops the emulated fold of the open
// devices, for the picture and for everything measured after it.
const shoot = async (page, device, name) => {
  const root = process.env.STORY_PAGE_SCREENSHOTS
  if (root) {
    await mkdir(`${root}/${device.name}`, { recursive: true })
    // A picture of a page that has stopped moving: two frames a moment apart are the same.
    let frame = ""
    await expect(async () => {
      const { data } = await cameras.get(page).send("Page.captureScreenshot", { format: "png" })
      const still = data === frame
      frame = data
      expect(still).toBe(true)
    }).toPass({ intervals: [250], timeout: 8000 })
    await writeFile(`${root}/${device.name}/${name}.png`, Buffer.from(frame, "base64"))
  }
}

// A sheet still sliding in is measured where it is not going to be.
const atRest = async (locator) => {
  let seen = ""
  await expect(async () => {
    const now = JSON.stringify(await box(locator))
    const still = now === seen
    seen = now
    expect(still).toBe(true)
  }).toPass({ intervals: [250] })
}

// Read to the end as a reader does, so that what hides on the way down has hidden.
const readToTheEnd = async (page) => {
  const scroller = page
    .locator(".article-container .simplebar-content-wrapper, .article-container .scroll-container")
    .first()
  const rect = await box(scroller)
  await page.mouse.move(rect.left + rect.width / 2, rect.top + rect.height / 2)
  await expect(async () => {
    await page.mouse.wheel(0, 600)
    const left = await scroller.evaluate(
      (node) => node.scrollHeight - node.clientHeight - node.scrollTop,
    )
    expect(left).toBeLessThanOrEqual(1)
  }).toPass()
}

/** Whether a pointer at the middle of the element reaches it, without scrolling to it. */
const inReach = (locator) =>
  locator.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const at = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    return Boolean(at) && node.contains(at)
  })

/** The same for its whole circle: the middle and eight points near the edge. */
const isWhollyInReach = (locator) =>
  locator.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const [x, y] = [rect.x + rect.width / 2, rect.y + rect.height / 2]
    // Round or not: around the middle, just inside its edges.
    const points = Array.from({ length: 8 }, (_, step) => (step * Math.PI) / 4).map((turn) => [
      x + Math.cos(turn) * rect.width * 0.45,
      y + Math.sin(turn) * rect.height * 0.45,
    ])
    return [[x, y], ...points].every((point) => {
      const at = document.elementFromPoint(...point)
      return Boolean(at) && node.contains(at)
    })
  })

// Chromium has no AirPlay: Safari and the iPhone apps declare this, and the player then has one
// button more.
const declareAirPlay = (page) =>
  page.addInitScript(() => {
    globalThis.WebKitPlaybackTargetAvailabilityEvent = class {}
  })

/** Opens a story of the "morning" edition whose text has a video, and brings the player in sight. */
const openVideoStory = async (page, mock) => {
  const clip = await readFile(new URL("support/stream.mp4", import.meta.url))
  const entry = await mock.json("/v1/entries/501")
  await page.route(`${mock.url}/v1/entries/501`, (route) =>
    route.fulfill({
      json: {
        ...entry,
        content: '<p>Story with a video.</p><video src="https://media.invalid/clip.mp4"></video>',
      },
    }),
  )
  await page.route("https://media.invalid/clip.mp4", (route) =>
    route.fulfill({ contentType: "video/mp4", body: clip }),
  )
  await page.goto("/catch-up/entry/501")
  const player = page.locator(".article-body .plyr--video")
  await expect(player.locator('.plyr__controls > button[data-plyr="play"]')).toBeVisible()
  await player.evaluate((node) => node.scrollIntoView({ block: "center" }))
  return player
}

/** The buttons of a player, one list for each row they take. */
const buttonRows = (player) =>
  player.evaluate((node) => {
    const rows = new Map()
    for (const button of node.querySelectorAll(
      ".plyr__controls > button, .plyr__controls > div > button",
    )) {
      if (button.offsetWidth > 0) {
        const top = Math.round(button.getBoundingClientRect().top)
        rows.set(top, [...(rows.get(top) ?? []), button.dataset.plyr])
      }
    }
    return [...rows.entries()].toSorted(([a], [b]) => a - b).map(([, names]) => names)
  })

for (const immersiveReader of [true, false]) {
  const variant = immersiveReader ? "immersive" : "classic"
  test(`STORY-PAGE-B-${variant}: Save is where the text ends and follows the bar`, async ({
    openApp,
    mock,
  }) => {
    await mock.dataset("immersive")
    const device = DEVICES[0]
    const page = await openDevice(openApp, device, { settings: { immersiveReader } })
    await page.goto("/all/entry/601")
    const footer = page.locator(".article-end")
    const save = footer.getByRole("button", { name: "Save", exact: true })
    const saved = footer.getByRole("button", { name: "Saved", exact: true })
    const bar = page.locator(
      ".reader-rail [data-action=star], .reader-action-bar [data-action=star]",
    )
    await expect(footer).toBeVisible()
    await expect(bar).toHaveAttribute("aria-pressed", "false")
    await readToTheEnd(page)
    await shoot(page, device, `75-end-${variant}`)
    await expect(save).toHaveAttribute("aria-pressed", "false", { timeout: 3000 })
    expect(await inReach(save)).toBe(true)
    const size = await box(save)
    console.log(`Save at the end (${variant}): ${size.width}×${size.height}`)
    expect(size.height).toBe(48)
    if (immersiveReader) {
      const done = await box(footer.getByRole("button", { name: "Done", exact: true }))
      expect(size.width).toBeCloseTo(done.width, 0)
      expect(size.top).toBe(done.top)
    }
    await save.click()
    await expect(saved).toHaveAttribute("aria-pressed", "true")
    await expect(bar).toHaveAttribute("aria-pressed", "true")
    await shoot(page, device, `75-end-${variant}-saved`)
    await saved.click()
    await expect(save).toHaveAttribute("aria-pressed", "false")
    await expect(bar).toHaveAttribute("aria-pressed", "false")
    // And the other way round: the bar's Save moves the one at the end.
    await bar.dispatchEvent("click")
    await expect(saved).toHaveAttribute("aria-pressed", "true")
  })
}

test("STORY-PAGE-B-narrow: the two buttons stack when a row has no room for both", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("immersive")
  const page = await openDevice(openApp, { ...DEVICES[0], width: 300, height: 700, insets: {} })
  await page.goto("/all/entry/601")
  const footer = page.locator(".article-end")
  const save = footer.getByRole("button", { name: "Save", exact: true })
  await expect(save).toBeVisible({ timeout: 3000 })
  const room = await box(footer.locator(".article-end__primary"))
  const [above, below] = await Promise.all([
    box(save),
    box(footer.getByRole("button", { name: "Done", exact: true })),
  ])
  console.log(`Narrow end: ${room.width}px of room, Save ${above.width}×${above.height}`)
  expect(room.width).toBeLessThan(280)
  expect(above.bottom).toBeLessThan(below.top)
  expect(above.width).toBeCloseTo(below.width, 0)
  expect(below.height).toBe(48)
})

test("STORY-PAGE-B-wide-classic: a bar that stays keeps the only Save", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("immersive")
  const device = DEVICES[2]
  const page = await openDevice(openApp, device, { settings: { immersiveReader: false } })
  await page.goto("/all/entry/601")
  await expect(page.locator(".article-end")).toBeVisible()
  await readToTheEnd(page)
  await shoot(page, device, "75-end-classic")
  const top = page.locator(".article-container .reader-bar__end").getByRole("button", {
    name: "Save",
  })
  expect(await inReach(top)).toBe(true)
  await expect(page.locator(".article-end__save")).toHaveCount(0)
})

for (const device of DEVICES) {
  test(`STORY-PAGE-C-${device.name}: text stories open directly under Back`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("immersive")
    const page = await openDevice(openApp, device)
    const hero = page.getByTestId("immersive-hero")
    const headline = hero.getByRole("heading", { level: 1 })
    const back = page.locator(".imm-chrome__back")
    const gap = async () => {
      const [titleRect, backRect] = await Promise.all([box(headline), box(back)])
      return titleRect.top - backRect.bottom
    }

    await page.goto("/all/entry/601")
    await expect(hero).toHaveAttribute("data-image", "loaded")
    const photoGap = await gap()
    await shoot(page, device, "article-with-photo")
    await page.goto("/all/entry/603")
    await expect(hero).toHaveAttribute("data-image", "none")
    await expect(headline).toBeVisible()
    await shoot(page, device, "23-no-photo")
    const textGap = await gap()
    console.log(`${device.name}: photo gap ${photoGap}px, text gap ${textGap}px`)
    expect(photoGap).toBeGreaterThan(24)
    expect(textGap).toBeGreaterThanOrEqual(0)
    expect(textGap).toBeLessThanOrEqual(24)
  })
}

test("STORY-PAGE-C-image-missing: a photo that fails at once opens like a story without one", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("immersive")
  const page = await openDevice(openApp, DEVICES[0])
  await page.route("**/img/601.png?**", (route) => route.fulfill({ status: 404 }))
  await page.goto("/all/entry/601")
  const hero = page.getByTestId("immersive-hero")
  await expect(hero).toHaveAttribute("data-image", "none")
  const [title, back] = await Promise.all([
    box(hero.getByRole("heading", { level: 1 })),
    box(page.locator(".imm-chrome__back")),
  ])
  console.log(`Missing photo: gap ${title.top - back.bottom}px`)
  expect(title.top - back.bottom).toBeGreaterThanOrEqual(0)
  expect(title.top - back.bottom).toBeLessThanOrEqual(24)
})

test("STORY-PAGE-C-full-page: a story over the whole open Fold opens right under Back too", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("immersive")
  // Without the fold's two segments, as the Fold's WebView reports it: the story takes the page.
  const page = await openDevice(openApp, { ...DEVICES[4], fold: undefined })
  await page.goto("/all/entry/603")
  const headline = page.getByTestId("immersive-hero").getByRole("heading", { level: 1 })
  await expect(headline).toBeVisible()
  const [title, back, reader] = await Promise.all([
    box(headline),
    box(page.locator(".imm-chrome__back")),
    box(page.locator(".article-container")),
  ])
  console.log(`Full page: ${reader.width}px, gap ${title.top - back.bottom}px`)
  expect(reader.width).toBeGreaterThan(900)
  expect(title.top - back.bottom).toBeGreaterThanOrEqual(0)
  expect(title.top - back.bottom).toBeLessThanOrEqual(24)
})

test("STORY-PAGE-C-beside-a-wide-list: the reader beside a list opens right under Back", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("immersive")
  const { page } = await openApp({
    path: "/all/entry/603",
    width: 1600,
    height: 900,
    settings: { markReadBy: "manually", themeMode: "dark" },
  })
  const reader = page.locator(".article-container-docked")
  const headline = reader.getByRole("heading", { level: 1 })
  await expect(headline).toBeVisible()
  const [pane, title, back] = await Promise.all([
    box(reader),
    box(headline),
    box(reader.locator(".imm-chrome__back")),
  ])
  console.log(`Beside a list: pane ${pane.width}px, gap ${title.top - back.bottom}px`)
  expect(pane.width).toBeGreaterThan(600)
  expect(title.top - back.bottom).toBeGreaterThanOrEqual(0)
  expect(title.top - back.bottom).toBeLessThanOrEqual(24)
})

test("STORY-PAGE-C-image-error: a late image failure keeps the headline in place", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("immersive")
  const page = await openDevice(openApp, DEVICES[0])
  const { promise: hold, resolve: fail } = Promise.withResolvers()
  await page.route("**/img/601.png?**", async (route) => {
    await hold
    await route.fulfill({ status: 404 })
  })
  await page.goto("/all/entry/601", { waitUntil: "domcontentloaded" })
  const hero = page.getByTestId("immersive-hero")
  const headline = hero.getByRole("heading", { level: 1 })
  try {
    await expect(hero).toHaveAttribute("data-image", "loading")
    // The opening is over by the time a late network failure arrives.
    await page.waitForTimeout(350)
    const before = await box(headline)
    fail()
    await expect(hero).toHaveAttribute("data-image", "none")
    const after = await box(headline)
    console.log(`Late hero error: ${before.top}px → ${after.top}px`)
    expect(after.top).toBeCloseTo(before.top, 0)
  } finally {
    fail()
  }
})

test("STORY-PAGE-C-same-photo: the room kept for a late failure ends with its story", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("immersive")
  const page = await openDevice(openApp, DEVICES[0])
  // Two stories with one photo, which never comes: late for the first, at once for the second.
  await page.route(`${mock.url}/v1/**`, async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    await route.fulfill({
      response,
      body: body.replaceAll(/img\/60[12]\.png\?palette=\w+/gu, "img/601.png?palette=forest"),
    })
  })
  const { promise: hold, resolve: fail } = Promise.withResolvers()
  await page.route("**/img/601.png?**", async (route) => {
    await hold
    await route.fulfill({ status: 404 })
  })
  await page.goto("/all/entry/601", { waitUntil: "domcontentloaded" })
  const hero = page.getByTestId("immersive-hero")
  try {
    await expect(hero).toHaveAttribute("data-image", "loading")
    await page.waitForTimeout(350)
    fail()
    await expect(hero).toHaveAttribute("data-reserved", "")
    // From here on every failure is at once, however busy the machine is.
    await page.evaluate(() => {
      const now = performance.now()
      performance.now = () => now
    })
    const asked = page.waitForRequest("**/img/601.png?**")
    await page.getByTestId("reader-rail").getByRole("button", { name: "Next article" }).click()
    await expect(page).toHaveURL(/\/all\/entry\/602$/u)
    await asked
    await expect(hero.getByRole("heading", { level: 1 })).toContainText("A fern survey")
    await expect(hero).toHaveAttribute("data-image", "none")
    await expect(hero).not.toHaveAttribute("data-reserved", /.*/u)
  } finally {
    fail()
  }
})

const pixelLuminance = (page, image) =>
  page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(bytes)], { type: "image/png" }),
      )
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = canvas.getContext("2d")
      ctx.drawImage(bitmap, 0, 0)
      const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
      const linear = Array.from({ length: 256 }, (_, channel) => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      let sum = 0
      let bright = 0
      for (let i = 0; i < data.length; i += 4) {
        const value =
          0.2126 * linear[data[i]] + 0.7152 * linear[data[i + 1]] + 0.0722 * linear[data[i + 2]]
        sum += value
        bright += Number(value > 0.4)
      }
      return { mean: sum / (data.length / 4), brightRatio: bright / (data.length / 4) }
    },
    [...image],
  )

test("STORY-PAGE-E: the sign-in picture is dimmed at night", async ({ openApp }) => {
  const device = DEVICES[2]
  const measure = async (themeMode) => {
    const page = await openDevice(openApp, device, {
      authenticated: false,
      settings: { themeMode },
    })
    await page.goto("/login")
    const picture = page.locator(".page-layout .background")
    await expect(picture).toBeVisible()
    await expect(page.locator("body")).toHaveAttribute("arco-theme", themeMode)
    const image = await picture.screenshot({ scale: "css" })
    await shoot(page, device, `34-login-${themeMode}`)
    return pixelLuminance(page, image)
  }
  const dark = await measure("dark")
  const light = await measure("light")
  console.log("sign-in luminance", { dark, light })
  expect(light.mean).toBeGreaterThan(0.2)
  expect(dark.mean).toBeLessThan(0.2)
  expect(dark.brightRatio).toBeLessThan(0.01)
})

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

const point = (text) => [{ text, paragraph_ids: ["p1"] }]

// A grounded summary in the shape the Summary API answers (schema 1 or 2, as asked).
const summaryAnswer = (path, request) => {
  const common = {
    request_id: request.request_id,
    entry_id: Number(path.match(/entries\/(\d+)/u)?.[1]),
    status: "complete",
    content_scope: "full",
    summary: SUMMARY_TEXT,
    summary_paragraph_ids: ["p1"],
    key_points: point("The first boat leaves before dawn."),
    limitations: [],
  }
  if (request.schema_version === "2") {
    return {
      ...common,
      schema_version: "2",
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
    }
  }
  return {
    ...common,
    schema_version: "1",
    action_points: [],
    provenance: {
      content_origin: "miniflux",
      content_fingerprint: "a".repeat(64),
      provider_id: "litellm",
      deployment_id: "s5-free",
      effective_model_id: "synthetic-s5-free",
      prompt_version: "summary-v1",
    },
  }
}

const AI_BUILD = process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED === "1"
const SUMMARY_COPY = {
  "en-US": {
    dialog: "Summary",
    summarize: "Summarize",
    busy: "Asking your server…",
    points: "Key points",
    provenance: "Written by S5, through your server",
    shortcut: "Made by your Shortcut “NewsFlux Summary” on this iPhone.",
  },
  "pt-BR": {
    dialog: "Resumo",
    summarize: "Resumir",
    busy: "Consultando seu servidor…",
    points: "Pontos principais",
    provenance: "Escrito por S5, por meio do seu servidor",
    shortcut: "Feito pelo seu Atalho “NewsFlux Summary” neste iPhone.",
  },
}

const mockServerSummary = async (page, hold, answer = {}) => {
  await page.route("**/api/ai/**", async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname.endsWith("/models")) {
      await route.fulfill({ json: catalog })
      return
    }
    await hold
    const json = { ...summaryAnswer(pathname, route.request().postDataJSON()), ...answer }
    await route.fulfill({ json })
  })
}

test("STORY-PAGE-A-empty-sections: an empty section is left out and a full list is kept", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const page = await openDevice(openApp, DEVICES[0], {
    provisionedApiKey: true,
    settings: { aiSummaryFocus: ["key_points", "facts_figures"] },
  })
  await mockServerSummary(page, undefined, {
    status: "partial",
    content_scope: "unknown",
    key_points: [],
    limitations: ["The source gives no figures."],
  })
  await page.goto("/catch-up")
  await page
    .getByTestId("magazine-page")
    .first()
    .getByRole("button", { name: "Summarize" })
    .first()
    .click()
  const dialog = page.getByRole("dialog", { name: "Summary" })
  if (!AI_BUILD) {
    await expect(dialog.locator(".summary-sheet__notice")).toBeVisible()
    return
  }
  const result = dialog.locator(".article-intelligence-summary__result")
  await expect(result.getByText(SUMMARY_TEXT, { exact: true })).toBeVisible()
  await shoot(page, DEVICES[0], "26-summary-empty-sections")
  await expect(result.locator("h3")).toHaveText(["Limitations"])
  await expect(result.getByText("The source gives no figures.")).toBeVisible()
  await expect(result.getByText("This summary may cover only part of the article.")).toBeVisible()
  await expect(dialog).not.toContainText("Not available in the article text.")
  await expect(dialog.getByRole("heading", { name: "Summary" })).toHaveCount(0)
})

for (const [language, copy] of Object.entries(SUMMARY_COPY)) {
  for (const inReader of [true, false]) {
    const origin = inReader ? "reader" : "catch-up"
    test(`STORY-PAGE-A-server-${origin}-${language}: the summary opens with the story text`, async ({
      mock,
      openApp,
    }) => {
      await mock.dataset("morning")
      const device = DEVICES[0]
      const page = await openDevice(openApp, device, {
        provisionedApiKey: true,
        settings: { language, aiSummaryFocus: ["key_points", "facts_figures"] },
      })
      const { promise: hold, resolve: answer } = Promise.withResolvers()
      await mockServerSummary(page, hold)
      await page.goto(inReader ? "/catch-up/entry/501" : "/catch-up")
      const summaryButton = (
        inReader ? page.getByTestId("reader-rail") : page.getByTestId("magazine-page").first()
      )
        .getByRole("button", { name: copy.summarize, exact: true })
        .first()
      if (inReader && !AI_BUILD) {
        await expect(summaryButton).toHaveCount(0)
        return
      }
      await summaryButton.click()
      const dialog = page.getByRole("dialog", { name: copy.dialog })
      const group = dialog.getByRole("group", { name: "Canal boats carry the early shift" })
      await expect(group).toBeVisible()
      if (!AI_BUILD) {
        await expect(dialog.locator(".summary-sheet__notice")).toBeVisible()
        return
      }
      try {
        await expect
          .soft(dialog.getByText(copy.busy, { exact: true }))
          .toBeVisible({ timeout: 2500 })
      } finally {
        answer()
      }
      const result = dialog.locator(".article-intelligence-summary__result")
      const text = result.getByText(SUMMARY_TEXT, { exact: true })
      await expect(text).toBeVisible()
      await shoot(page, device, `26-summary-${origin}-${language}`)
      const fontSize = await text.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).fontSize),
      )
      const order = await result.evaluate((node) =>
        [...node.children].map((child) => child.tagName),
      )
      console.log(`${origin}/${language}: body ${fontSize}px, order ${order.join(" ")}`)
      await expect(result.locator(":scope > :first-child")).toHaveText(SUMMARY_TEXT)
      expect(fontSize).toBeGreaterThanOrEqual(17)
      expect(fontSize).toBeLessThanOrEqual(18)
      const lineHeight = await text.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).lineHeight),
      )
      expect(lineHeight / fontSize).toBeCloseTo(1.5, 1)
      const list = result.locator("ul").first()
      expect(
        await list.evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingLeft)),
      ).toBeLessThanOrEqual(20)
      // With the system's text at 200%, the summary grows with it.
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"))
      await expect(text).toHaveCSS("font-size", `${fontSize * 2}px`)
      await shoot(page, device, `53-summary-200-${origin}-${language}`)
      await page.evaluate(() => (document.documentElement.style.fontSize = ""))
      await expect(result.getByRole("heading", { name: copy.points })).toBeVisible()
      await expect(result.locator("h3")).toHaveCount(1)
      await expect(result.getByText(copy.provenance, { exact: true })).toHaveCount(1)
      const headline = group.locator(".summary-sheet__headline")
      const headlineRect = await box(headline)
      if (inReader) {
        expect(headlineRect.height).toBeLessThanOrEqual(1)
        await expect(group.locator(".summary-sheet__source")).toHaveCount(0)
      } else {
        expect(headlineRect.height).toBeGreaterThan(1)
        await expect(group.locator(".summary-sheet__source")).toBeVisible()
        const textRect = await box(text)
        expect(headlineRect.bottom).toBeLessThan(textRect.top)
      }
    })
  }
}

const CONTROLS =
  "button:visible, a[href]:visible, select:visible, textarea:visible, input:not([type=hidden]):visible, [role=button]:visible, [role^=menuitem]:visible, label.arco-radio-button:visible"

// What a thumb cannot aim at: what is shown to a screen reader alone, or is not on the page shown.
const isNoTarget = (node) => {
  const rect = node.getBoundingClientRect()
  return (
    !node.isConnected ||
    rect.width <= 2 ||
    rect.height <= 2 ||
    Boolean(node.closest("[inert], [aria-hidden=true], .visually-hidden, .a11y-visually-hidden")) ||
    (node.tagName === "INPUT" && getComputedStyle(node).opacity === "0")
  )
}

const isShort = ({ width, height }) => width < 44 || height < 44

const targetOf = async (control) => {
  const measure = async () => {
    const { box: drawn, hit } = await hitExtent(control)
    return {
      drawn: `${Math.round(drawn.width)}×${Math.round(drawn.height)}`,
      width: Math.ceil(hit.width),
      height: Math.ceil(hit.height),
    }
  }
  const first = await measure()
  if (!isShort(first)) {
    return first
  }
  // Under the fold of the screen or behind a bar: bring it to the middle and measure again. A long
  // list settles its rows after a scroll and takes no taps meanwhile, so one look is not enough.
  let last = first
  await expect(async () => {
    await control.evaluate((node) => node.scrollIntoView({ block: "center", inline: "nearest" }))
    last = await measure()
    expect(isShort(last)).toBe(false)
  })
    .toPass({ intervals: [100, 250, 500], timeout: 4000 })
    .catch(() => null)
  return last
}

/** The real target of every control under `root`. */
const targetsOf = async (page, root, selectors = CONTROLS) => {
  const sizes = []
  for (const control of await page.locator(root).locator(selectors).elementHandles()) {
    if (await control.evaluate(isNoTarget)) {
      continue
    }
    const label = await control.evaluate((node) => {
      const name =
        node.getAttribute("aria-label") ||
        node.getAttribute("title") ||
        node.textContent.trim().replaceAll(/\s+/gu, " ") ||
        node.dataset.plyr ||
        node.classList[0] ||
        node.tagName
      return name.slice(0, 48)
    })
    sizes.push({ label, ...(await targetOf(control)) })
  }
  return sizes
}

const report = (device, recorded) => {
  console.log(`Targets ${device.name}: ${JSON.stringify(recorded)}`)
  for (const [name, sizes] of Object.entries(recorded)) {
    expect.soft(sizes.length, name).toBeGreaterThan(0)
    expect
      .soft(
        sizes.filter((size) => isShort(size)),
        `${device.name} ${name}`,
      )
      .toEqual([])
  }
}

const openSearch = async (page) => {
  await page
    .getByRole("button", { name: /^Search(?::|$)/u })
    .first()
    .tap()
  return page.getByRole("textbox", { name: "Search article titles and content" })
}

for (const device of DEVICES) {
  test(`STORY-PAGE-D-lists-${device.name}: every control of the lists has a 44px target`, async ({
    mock,
    openApp,
  }) => {
    test.setTimeout(120_000)
    await mock.dataset("morning")
    const page = await openDevice(openApp, device, { provisionedApiKey: true })
    const recorded = {}
    for (const [name, path, ready, root] of [
      ["catch-up", "/catch-up", ".mag-page", ".morning-edition"],
      ["discover", "/discover", ".discover-chips", ".discover-page"],
      ["sources", "/sources", ".sources-category", ".sources-page"],
      ["list", "/all", ".entry-list a.article-entry", ".entry-col"],
    ]) {
      await page.goto(path)
      await expect(page.locator(ready).first()).toBeVisible()
      await shoot(page, device, name)
      recorded[name] = await targetsOf(page, root)
    }
    if (device.fold) {
      await mock.dataset("lists")
      await page.goto("/feed/21")
      await expect(page.getByRole("button", { name: "Look of this source" })).toBeVisible()
      await shoot(page, device, "05-source-header")
      recorded["source-header"] = await targetsOf(
        page,
        ".entry-col .list-hero, .entry-col .list-pill-bar",
      )
    }
    report(device, recorded)
  })

  test(`STORY-PAGE-D-chips-${device.name}: the chips of a filtered list have 44px targets`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const page = await openDevice(openApp, device, {
      settings: { listTools: EVERY_LIST_TOOL },
    })
    const recorded = {}
    await page.goto("/all")
    await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
    if (device.fold) {
      await page.getByRole("button", { name: "Select date" }).tap()
    } else {
      await page.getByRole("button", { name: "More list options" }).tap()
      await page.getByRole("menuitem", { name: /^Date/u }).tap()
    }
    await page.getByRole("button", { name: "Last 7 days" }).tap()
    await expect(page.locator("button.active-date-filter")).toBeVisible()
    const search = await openSearch(page)
    await search.fill("city")
    await search.press("Enter")
    await expect(page.locator(".active-search-filter")).toBeVisible()
    await expect(page.getByRole("dialog")).toBeHidden()
    await shoot(page, device, "08-chips-date-search")
    recorded["date-and-search"] = await targetsOf(
      page,
      ".entry-col",
      ".active-search-filter button:visible, button.active-date-filter:visible",
    )

    await page.goto("/starred")
    await expect(page.locator(".list-status-pills").first()).toBeVisible()
    recorded.saved = await targetsOf(
      page,
      ".entry-col",
      ".list-status-pills label.arco-radio-button:visible",
    )

    await page.goto("/all")
    await expect(page.locator(".entry-list a.article-entry").first()).toBeVisible()
    const words = await openSearch(page)
    await words.fill("city")
    const viewName = page.getByLabel("View name")
    const myViews = page.getByRole("button", { name: "My views" })
    await expect(viewName.or(myViews).first()).toBeVisible()
    if (!(await viewName.isVisible())) {
      await myViews.tap()
    }
    await viewName.fill("City stories")
    await page.getByRole("button", { name: "Save this view" }).tap()
    await expect(page.getByText("View saved on this browser.")).toBeVisible()
    await page.getByRole("button", { name: /^Open /u }).tap()
    await expect(page.locator(".active-smart-view")).toBeVisible()
    await expect(page.getByRole("dialog")).toBeHidden()
    await shoot(page, device, "10-chips-saved-view")
    recorded["saved-view"] = await targetsOf(page, ".active-smart-view")
    report(device, recorded)
  })

  test(`STORY-PAGE-D-story-${device.name}: the summary sheet and a video have 44px targets`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const page = await openDevice(openApp, device, { provisionedApiKey: true })
    const isIPhone = device.name.startsWith("iphone")
    if (isIPhone) {
      await declareAirPlay(page)
    }
    const recorded = {}
    await mockServerSummary(page)
    await page.goto("/catch-up")
    await page
      .getByTestId("magazine-page")
      .first()
      .getByRole("button", { name: "Summarize" })
      .first()
      .click()
    const dialog = page.getByRole("dialog", { name: "Summary" })
    await expect(dialog).toBeVisible()
    if (AI_BUILD) {
      await expect(dialog.getByText(SUMMARY_TEXT, { exact: true })).toBeVisible()
    }
    await atRest(dialog)
    await shoot(page, device, "26-summary-sheet")
    recorded.summary = await targetsOf(page, ".summary-sheet")

    const player = await openVideoStory(page, mock)
    await shoot(page, device, "17-video")
    recorded.video = await targetsOf(page, ".article-body .plyr--video")
    // The whole of the large Play is clear of the controls, which take one row or two, never three.
    await player.evaluate((node) => node.scrollIntoView({ block: "center" }))
    await expect.poll(() => isWhollyInReach(player.locator(".plyr__control--overlaid"))).toBe(true)
    const rows = await buttonRows(player)
    console.log(`Rows ${device.name}: ${JSON.stringify(rows)}`)
    expect(rows.length).toBeLessThanOrEqual(2)
    const seek = await box(player.locator('input[data-plyr="seek"]'))
    expect(seek.width).toBeGreaterThanOrEqual(130)

    const settings = player.locator('.plyr__menu > button[data-plyr="settings"]')
    await settings.click()
    const menu = player.locator(".plyr__menu__container")
    await expect(menu).toBeVisible()
    await shoot(page, device, "17-video-settings")
    recorded["video-menu"] = await targetsOf(
      page,
      ".article-body .plyr--video .plyr__menu__container",
    )
    // A row of the menu is still a row: as wide as the menu.
    const row = menu.getByRole("menuitem").first()
    const [rowBox, menuBox] = await Promise.all([box(row), box(menu)])
    expect(rowBox.width).toBeGreaterThan(menuBox.width * 0.8)
    // Back, Play and Forward are one group, whatever the player's width.
    const [rewind, playSmall, forward] = await Promise.all(
      ["rewind", "play", "fast-forward"].map((name) =>
        box(player.locator(`.plyr__controls > button[data-plyr="${name}"]`)),
      ),
    )
    expect(playSmall.left - rewind.right).toBeLessThanOrEqual(12)
    expect(forward.left - playSmall.right).toBeLessThanOrEqual(12)
    // What this player cannot do (no captions, no AirPlay on Android) stays hidden.
    await expect(player.locator('button[data-plyr="captions"]')).toBeHidden()
    await expect(player.locator('button[data-plyr="airplay"]')).toBeVisible({ visible: isIPhone })
    report(device, recorded)
  })
}

test("STORY-PAGE-D-video-widths: whatever the width, the seek bar has room and the large Play is whole or gone", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  for (const { width, airPlay, articleWidth = 69, isLarge, isOneRow = false } of [
    { width: 320, airPlay: true, isLarge: false },
    { width: 344, airPlay: false, isLarge: true },
    { width: 375, airPlay: true, isLarge: true },
    { width: 620, airPlay: true, isLarge: true },
    { width: 669, airPlay: true, isLarge: true },
    { width: 720, airPlay: true, isLarge: true },
    { width: 1600, airPlay: true, isLarge: true },
    // The reader at its widest: one row holds the whole bar.
    { width: 1600, airPlay: true, articleWidth: 100, isLarge: true, isOneRow: true },
  ]) {
    const page = await openDevice(
      openApp,
      { name: "width", width, height: 760, insets: {} },
      { settings: { articleWidth } },
    )
    if (airPlay) {
      await declareAirPlay(page)
    }
    const player = await openVideoStory(page, mock)
    const large = player.locator(".plyr__control--overlaid")
    const [frame, seek, rows] = await Promise.all([
      box(player),
      box(player.locator('input[data-plyr="seek"]')),
      buttonRows(player),
    ])
    console.log(
      `Width ${width}: player ${frame.width}, seek ${seek.width}, ${JSON.stringify(rows)}`,
    )
    expect(seek.width, `${width}px`).toBeGreaterThanOrEqual(130)
    if (isOneRow) {
      expect(frame.width).toBeGreaterThanOrEqual(640)
      expect(rows).toHaveLength(1)
    }
    if (isLarge) {
      await expect.poll(() => isWhollyInReach(large), `${width}px`).toBe(true)
    } else {
      await expect(large, `${width}px`).toBeHidden()
      expect(await inReach(player.locator('.plyr__controls > [data-plyr="play"]'))).toBe(true)
    }
    // Every speed of the longest menu can be reached, whole.
    await player.locator('.plyr__menu > button[data-plyr="settings"]').click()
    const menu = player.locator(".plyr__menu__container")
    await atRest(menu)
    await player.getByRole("menuitem", { name: /^Speed/u }).click()
    const speeds = menu.getByRole("menuitemradio")
    await expect(speeds).toHaveCount(8)
    await atRest(menu)
    if (process.env.SHOTS) {
      await page.screenshot({ path: `${process.env.SHOTS}/speed-${width}.png` })
    }
    const frameNow = await box(menu)
    for (const speed of await speeds.all()) {
      expect(await isWhollyInReach(speed), `${width}px ${await speed.textContent()}`).toBe(true)
      const bounds = await box(speed)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
      expect(bounds.right).toBeLessThanOrEqual(frameNow.right)
    }
    await speeds.last().click()
    await expect.poll(() => player.locator("video").evaluate((video) => video.playbackRate)).toBe(4)
    await page.close()
  }
})

for (const [language, copy] of Object.entries(SUMMARY_COPY)) {
  test(`STORY-PAGE-A-shortcut-${language}: the Shortcut is credited once after the answer`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const page = await openDevice(openApp, DEVICES[0], {
      provisionedApiKey: true,
      userAgent: IPHONE_UA,
      settings: { language, aiSummaryEngine: "shortcut" },
    })
    const context = page.context()
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "platform", { get: () => "iPhone" })
      globalThis.addEventListener("newsflux:shortcut-launch", (event) => {
        const payload = JSON.parse(new URL(event.detail.url).searchParams.get("text"))
        globalThis.shortcutAnswer = `NFS1 ${payload.nonce}\nA short answer made by the Shortcut.`
        event.preventDefault()
      })
    })
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await page.goto("/catch-up/entry/501")
    const button = page.getByTestId("reader-rail").getByRole("button", { name: copy.summarize })
    if (!AI_BUILD) {
      await expect(button).toHaveCount(0)
      return
    }
    await button.click()
    const dialog = page.getByRole("dialog", { name: copy.dialog })
    const waiting = dialog.getByTestId("shortcut-summary-waiting")
    await expect(waiting).toBeVisible()
    await page.evaluate(() => navigator.clipboard.writeText(globalThis.shortcutAnswer))
    await waiting.getByRole("button").first().click()
    const result = dialog.getByTestId("shortcut-summary-result")
    await expect(result.getByText("A short answer made by the Shortcut.")).toBeVisible()
    await expect(result.locator(":scope > :first-child")).toHaveText(
      "A short answer made by the Shortcut.",
    )
    await expect(dialog.getByText(copy.shortcut, { exact: true })).toHaveCount(1)
    await expect(dialog.locator(".article-intelligence-summary__meta")).toHaveCount(1)
  })
}

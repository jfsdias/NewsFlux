import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import process from "node:process"

import { hitExtent } from "./support/app.js"
import { box, IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { badge, toggle } from "./support/not-news.js"
import { paintedContrast } from "./support/painted-contrast.js"

const air = { name: "air", width: 420, height: 912, bottom: 34 }
const duo = { name: "duo", width: 951, height: 669, right: 84, bottom: 34, fold: 467 }
const duoClosed = { name: "duo-closed", width: 466, height: 678, right: 84 }
const fold = { name: "fold", width: 933, height: 704, fold: 458 }
const foldClosed = { name: "fold-closed", width: 475, height: 751 }
const themes = ["dark", "light"]
const articleScroll =
  ".article-container .simplebar-content-wrapper, .article-container .scroll-container"

const posture = async (cdp, { width, height, bottom = 0, right = 0, fold: offset }) => {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: true,
    ...(offset && { displayFeature: { orientation: "vertical", offset, maskLength: 16 } }),
  })
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom, right } })
}

const deviceApp = async (openApp, device, settings = {}) => {
  const { context, page } = await openApp({
    path: null,
    width: device.width,
    height: device.height,
    touch: true,
    ...(!device.name.startsWith("fold") && { userAgent: IPHONE_UA }),
    settings: {
      immersiveReader: true,
      markReadBy: "manually",
      showStatus: "all",
      themeMode: "dark",
      ...settings,
    },
  })
  const cdp = await context.newCDPSession(page)
  await posture(cdp, device)
  await page.emulateMedia({ reducedMotion: "reduce" })
  return { page, cdp }
}

const shoot = async (cdp, device, name) => {
  const root = process.env.AUDIT_REST_SCREENSHOTS
  if (root) {
    await mkdir(root, { recursive: true })
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" })
    await writeFile(`${root}/${name}-${device.name}.png`, Buffer.from(data, "base64"))
  }
}

const report = (id, measures) => console.log(id, JSON.stringify(measures))

// A: how much of a sheet is still below, and whether it says so.
const fadeState = (scroller) =>
  scroller.evaluate((node) => {
    const fade = node.querySelector(".sheet-scroll-fade")
    const remaining = Math.round(node.scrollHeight - node.clientHeight - node.scrollTop)
    const { bottom, height } = fade?.getBoundingClientRect() ?? {}
    // Drawn, and lying over the last 28px of what is on screen.
    const inPlace = height === 28 && Math.abs(bottom - node.getBoundingClientRect().bottom) <= 1
    return {
      remaining: Math.max(0, remaining),
      faded: inPlace && getComputedStyle(fade).backgroundImage !== "none",
    }
  })

const remainingBelow = async (scroller) => {
  const { remaining } = await fadeState(scroller)
  return remaining
}

// The fade stands while something is still below, and only then.
const expectFadeToTell = (scroller) =>
  expect
    .poll(async () => {
      const { remaining, faded } = await fadeState(scroller)
      return faded === remaining > 1
    })
    .toBe(true)

const scrollToEnd = (scroller) =>
  scroller.evaluate((node) => {
    node.scrollTop = node.scrollHeight
  })

for (const device of [duo, duoClosed, fold, foldClosed, air]) {
  test(`AUDIT-REST-A-${device.name}: More says that rows remain below, and stops saying it at the end`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("immersive")
    for (const themeMode of themes) {
      const { page, cdp } = await deviceApp(openApp, device, { themeMode })
      // A story with comments, on a device that can share: the longest More there is.
      await page.addInitScript(() => {
        navigator.share = () => Promise.resolve()
      })
      const entry = await mock.json("/v1/entries/603")
      await page.route(`${mock.url}/v1/entries/603`, (route) =>
        route.fulfill({ json: { ...entry, comments_url: "https://example.invalid/comments" } }),
      )
      await page.goto("/all/entry/603")
      await page.getByRole("button", { name: "More actions", exact: true }).click()
      const dialog = page.getByRole("dialog", { name: "More", exact: true })
      const rows = dialog.locator(".reader-action-sheet__item")
      await expect(rows.first()).toBeVisible()
      // The sheet rises into place.
      await page.waitForTimeout(400)
      await expectFadeToTell(dialog)
      const before = await fadeState(dialog)
      if (before.faded) {
        const takesTaps = await dialog.locator(".sheet-scroll-fade").evaluate((fade) => {
          const rect = fade.getBoundingClientRect()
          const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
          return hit === fade
        })
        expect(takesTaps).toBe(false)
      }
      await shoot(cdp, device, `A-more-${themeMode}`)
      await scrollToEnd(dialog)
      await expect.poll(() => fadeState(dialog)).toEqual({ remaining: 0, faded: false })
      const last = await box(rows.last())
      report(`A-${device.name}-${themeMode}`, {
        rows: await rows.count(),
        before,
        clearance: device.height - last.bottom,
      })
      if (device !== air) {
        expect(before.remaining).toBeGreaterThan(1)
      }
      expect(last.bottom).toBeLessThanOrEqual(device.height - (device.bottom ?? 0))
      await page.context().close()
    }
  })
}

for (const device of [duo, duoClosed, air]) {
  test(`AUDIT-REST-A-text-${device.name}: text settings say nothing while they fit and tell once customized`, async ({
    openApp,
  }) => {
    for (const themeMode of themes) {
      const { page, cdp } = await deviceApp(openApp, device, { themeMode })
      await page.goto("/all/entry/3")
      await page.getByRole("button", { name: "Text", exact: true }).click()
      const dialog = page.getByRole("dialog", { name: "Text" })
      await expect(dialog).toBeVisible()
      await page.waitForTimeout(400)
      await expect.poll(() => fadeState(dialog)).toEqual({ remaining: 0, faded: false })
      await dialog.getByRole("button", { name: "Customize" }).click()
      await expect.poll(() => remainingBelow(dialog)).toBeGreaterThan(1)
      await expectFadeToTell(dialog)
      await shoot(cdp, device, `A-text-${themeMode}`)
      await scrollToEnd(dialog)
      await expect.poll(() => fadeState(dialog)).toEqual({ remaining: 0, faded: false })
      await page.context().close()
    }
  })
}

for (const device of [duoClosed, air]) {
  test(`AUDIT-REST-A-summary-${device.name}: the summary sheet's text tells that it goes on`, async ({
    mock,
    openApp,
  }) => {
    await mock.dataset("morning")
    const { page, cdp } = await deviceApp(openApp, device)
    await page.goto("/catch-up")
    await expect(page.getByTestId("magazine-lead").first()).toBeVisible()
    await page.keyboard.press("s")
    const text = page.locator(".summary-sheet__body")
    await expect(text).toBeVisible()
    await page.addStyleTag({
      content:
        ".summary-sheet__body * { font-size: 3.5rem !important; line-height: 1.4 !important; }",
    })
    await expect.poll(() => remainingBelow(text)).toBeGreaterThan(1)
    await expectFadeToTell(text)
    await shoot(cdp, device, "A-summary-dark")
    await scrollToEnd(text)
    await expect.poll(() => fadeState(text)).toEqual({ remaining: 0, faded: false })
  })
}

// B: the reading progress line, track and fill, ends where the usable width ends.
for (const immersiveReader of [true, false]) {
  for (const device of [duoClosed, duo, air]) {
    test(`AUDIT-REST-B-${immersiveReader ? "immersive" : "classic"}-${device.name}: the full progress line ends at the usable edge`, async ({
      openApp,
    }) => {
      const { page } = await deviceApp(openApp, device, { immersiveReader })
      await page.goto("/all/entry/3")
      const track = page.getByTestId("reading-progress")
      await expect(track).toHaveAttribute("data-active", "true")
      await scrollToEnd(page.locator(articleScroll).first())
      const fill = track.locator(".reading-progress__fill")
      await expect(fill).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)")
      const [trackBox, fillBox] = await Promise.all([box(track), box(fill)])
      const usable = device.width - (device.right ?? 0)
      const measured = { track: trackBox.right, fill: fillBox.right, usable }
      report(`B-${device.name}`, { immersiveReader, ...measured })
      expect(measured).toEqual({ track: usable, fill: usable, usable })
    })
  }
}

// C: a video or an audio that cannot be played.
const mediaURL = "https://media.invalid/audit.mp4"
const audioURL = "https://media.invalid/audit.wav"
const clipPath = path.join(import.meta.dirname, "support", "stream.mp4")
const posterURL = "https://media.invalid/poster.svg"
const poster = {
  contentType: "image/svg+xml",
  body: "<svg xmlns='http://www.w3.org/2000/svg' width='16' height='9'><rect width='16' height='9' fill='white'/></svg>",
}

// A tenth of a second of silence.
const silence = () => {
  const data = Buffer.alloc(800, 128)
  const header = Buffer.alloc(44)
  header.write("RIFF", 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write("WAVEfmt ", 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(8000, 24)
  header.writeUInt32LE(8000, 28)
  header.writeUInt16LE(1, 32)
  header.writeUInt16LE(8, 34)
  header.write("data", 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

const storyWith = async (page, mock, content) => {
  const entry = await mock.json("/v1/entries/3")
  await page.route(`${mock.url}/v1/entries/3`, (route) =>
    route.fulfill({ json: { ...entry, content: `${content}<p>Following words.</p>` } }),
  )
}

// The media's own address: it fails until the test mends it.
const media = async (page, url, answer) => {
  const file = { broken: true }
  await page.route(url, (route) => route.fulfill(file.broken ? { status: 404, body: "" } : answer))
  return file
}

// How far into the story a paragraph stands.
const placeInStory = (paragraph) =>
  paragraph.evaluate(
    (node) =>
      node.getBoundingClientRect().top - node.closest(".article-body").getBoundingClientRect().top,
  )

const videoAnswer = async () => ({ contentType: "video/mp4", body: await readFile(clipPath) })

const expectReadableTargets = async (page, recovery, names) => {
  for (const [role, name] of names) {
    const target = recovery.getByRole(role, { name })
    const size = await box(target)
    expect(size.height).toBeGreaterThanOrEqual(44)
    expect(size.width).toBeGreaterThanOrEqual(44)
  }
}

const expectContrast = async (page) => {
  for (const part of ["p", "a", "button"]) {
    const selector = `.media-recovery__content ${part}`
    if (await page.locator(selector).count()) {
      expect(await paintedContrast(page, selector)).toBeGreaterThanOrEqual(4.5)
    }
  }
}

for (const device of [air, duoClosed, duo, foldClosed, fold]) {
  test(`AUDIT-REST-C-${device.name}: a failed video keeps its place, says so and comes back`, async ({
    mock,
    openApp,
  }) => {
    for (const themeMode of themes) {
      const { page, cdp } = await deviceApp(openApp, device, { themeMode })
      await storyWith(page, mock, `<video src="${mediaURL}" poster="${posterURL}"></video>`)
      let fail
      const failing = new Promise((resolve) => {
        fail = resolve
      })
      const file = { broken: true }
      const clip = await videoAnswer()
      await page.route(mediaURL, async (route) => {
        await failing
        await route.fulfill(file.broken ? { status: 404, body: "" } : clip)
      })
      await page.route(posterURL, (route) => route.fulfill(poster))
      await page.goto("/all/entry/3")
      const player = page.locator(".article-body .plyr--video")
      await player.scrollIntoViewIfNeeded()
      const following = page.getByText("Following words.")
      const before = await placeInStory(following)
      const message = page.getByText("This video can't play here.", { exact: true })
      await expect(message).toHaveCount(0)
      fail()
      await expect(message).toBeVisible()
      await expect(page.locator(".article-body [data-plyr=play]").first()).toBeHidden()
      const recovery = page.locator(".media-recovery")
      // White, the worst the words can lie on.
      await expect
        .poll(() =>
          recovery.locator(".media-recovery__poster").evaluate(({ naturalWidth }) => naturalWidth),
        )
        .toBeGreaterThan(0)
      expect(await box(recovery.locator(".media-recovery__poster"))).toEqual(await box(recovery))
      const after = await placeInStory(following)
      report(`C-${device.name}-${themeMode}`, { before, after })
      expect(Math.abs(after - before)).toBeLessThanOrEqual(1)
      const open = recovery.getByRole("link", { name: "Open the file" })
      await expect(open).toHaveAttribute("href", mediaURL)
      await expect(open).toHaveAttribute("target", "_blank")
      await expectReadableTargets(page, recovery, [
        ["link", "Open the file"],
        ["button", "Try again"],
      ])
      await expectContrast(page)
      await shoot(cdp, device, `C-video-${themeMode}`)
      file.broken = false
      await recovery.getByRole("button", { name: "Try again" }).click()
      await expect(recovery).toHaveCount(0)
      await expect(player).toBeVisible()
      await expect
        .poll(() =>
          page.locator(".article-body video").evaluate(({ error, readyState }) => ({
            error: Boolean(error),
            ready: readyState >= 1,
          })),
        )
        .toEqual({ error: false, ready: true })
      await expect(page.locator(".content-error-boundary")).toHaveCount(0)
      await expect(page.locator(".media-player-failed")).toHaveCount(0)
      await page.context().close()
    }
  })
}

test("AUDIT-REST-C-offline: without a connection the notice says so and returns by itself", async ({
  mock,
  openApp,
}) => {
  const { page, cdp } = await deviceApp(openApp, duoClosed)
  await storyWith(page, mock, `<video src="${mediaURL}"></video>`)
  const file = await media(page, mediaURL, await videoAnswer())
  await page.goto("/all/entry/3")
  const recovery = page.locator(".media-recovery")
  await expect(recovery).toBeVisible()
  await recovery.scrollIntoViewIfNeeded()
  await page.context().setOffline(true)
  await expect(
    recovery.getByText("You're offline. This video plays when you're back.", { exact: true }),
  ).toBeVisible()
  await expect(recovery.getByRole("link")).toHaveCount(0)
  await expect(recovery.getByRole("button", { name: "Try again" })).toBeVisible()
  await shoot(cdp, duoClosed, "C-offline-dark")
  file.broken = false
  await page.context().setOffline(false)
  await expect(recovery).toHaveCount(0)
  await expect(page.locator(".article-body .plyr--video")).toBeVisible()
  await expect(page.locator(".content-error-boundary")).toHaveCount(0)
})

test("AUDIT-REST-C-playing: a video that fails while it plays stops behind the notice", async ({
  mock,
  openApp,
}) => {
  const { page } = await deviceApp(openApp, duoClosed)
  await storyWith(page, mock, `<video src="${mediaURL}"></video>`)
  const file = await media(page, mediaURL, await videoAnswer())
  file.broken = false
  await page.goto("/all/entry/3")
  const video = page.locator(".article-body video")
  await video.scrollIntoViewIfNeeded()
  await expect(page.locator(".article-body .plyr--video")).toBeVisible()
  await video.evaluate(async (node) => {
    node.muted = true
    node.loop = true
    await node.play()
    // The rest of the file is lost in the middle of the playing.
    Object.defineProperty(node, "error", { value: { code: 2 } })
    node.dispatchEvent(new Event("error"))
  })
  await expect(page.locator(".media-recovery")).toBeVisible()
  expect(await video.evaluate((node) => node.paused)).toBe(true)
})

test("AUDIT-REST-C-narrow: at 264px and 200% text the whole notice can be read", async ({
  mock,
  openApp,
}) => {
  const narrow = { name: "air", width: 264, height: 912, bottom: 34 }
  const { page, cdp } = await deviceApp(openApp, narrow)
  await storyWith(page, mock, `<video src="${mediaURL}"></video>`)
  await media(page, mediaURL, await videoAnswer())
  await page.goto("/all/entry/3")
  const recovery = page.locator(".media-recovery")
  await expect(recovery).toBeVisible()
  await page.addStyleTag({
    content: ".media-recovery__content { font-size: 1.75rem !important; }",
  })
  await recovery.scrollIntoViewIfNeeded()
  const clipped = await recovery.evaluate((node) => {
    const frame = node.getBoundingClientRect()
    return [...node.querySelectorAll("p, a, button")].filter((part) => {
      const rect = part.getBoundingClientRect()
      return (
        rect.left < frame.left - 0.5 ||
        rect.right > frame.right + 0.5 ||
        rect.top < frame.top - 0.5 ||
        rect.bottom > frame.bottom + 0.5 ||
        part.scrollWidth > part.clientWidth + 1
      )
    }).length
  })
  expect(clipped).toBe(0)
  await shoot(cdp, narrow, "C-narrow-dark")
})

test("AUDIT-REST-C-audio-file: an audio attachment that fails says so where the player was", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("lists")
  // One line, as high as the player, where the words and the two actions fit; two on the narrow Duo.
  for (const [device, themeMode] of [
    [duoClosed, "dark"],
    [air, "light"],
  ]) {
    const { page, cdp } = await deviceApp(openApp, device, { themeMode })
    let fail
    const failing = new Promise((resolve) => {
      fail = resolve
    })
    const file = { broken: true }
    await page.route(/\.mp3(\?|$)/u, async (route) => {
      await failing
      await route.fulfill(
        file.broken ? { status: 404, body: "" } : { contentType: "audio/wav", body: silence() },
      )
    })
    await page.goto("/all/entry/603")
    const player = page.locator(".plyr--audio").first()
    await expect(player).toBeVisible()
    const before = await box(player)
    fail()
    const recovery = page.locator(".media-recovery")
    await expect(recovery.getByText("This audio can't play here.", { exact: true })).toBeVisible()
    await recovery.scrollIntoViewIfNeeded()
    await expectReadableTargets(page, recovery, [
      ["link", "Open the file"],
      ["button", "Try again"],
    ])
    await expectContrast(page)
    const notice = await box(recovery)
    report(`C-audio-${device.name}`, { player: before.height, notice: notice.height })
    if (device === air) {
      expect(Math.abs(notice.height - before.height)).toBeLessThanOrEqual(1)
    }
    await shoot(cdp, device, `C-audio-${themeMode}`)
    file.broken = false
    await recovery.getByRole("button", { name: "Try again" }).click()
    await expect(recovery).toHaveCount(0)
    await expect(player).toBeVisible()
    await expect(page.locator(".content-error-boundary")).toHaveCount(0)
    await page.context().close()
  }
})

test("AUDIT-REST-C-audio-story: an audio in the text fails only once it is asked to play", async ({
  mock,
  openApp,
}) => {
  const { page } = await deviceApp(openApp, duoClosed)
  await storyWith(page, mock, `<audio controls preload="none" src="${audioURL}"></audio>`)
  const file = await media(page, audioURL, { contentType: "audio/wav", body: silence() })
  await page.goto("/all/entry/3")
  const audio = page.locator(".article-body audio")
  await audio.scrollIntoViewIfNeeded()
  const recovery = page.locator(".media-recovery")
  await page.waitForTimeout(500)
  await expect(recovery).toHaveCount(0)
  await audio.evaluate((node) => node.play().catch(() => {}))
  await expect(recovery.getByText("This audio can't play here.", { exact: true })).toBeVisible()
  await expectReadableTargets(page, recovery, [
    ["link", "Open the file"],
    ["button", "Try again"],
  ])
  file.broken = false
  await recovery.getByRole("button", { name: "Try again" }).click()
  await expect(recovery).toHaveCount(0)
  await expect(audio).toHaveAttribute("src", audioURL)
  await expect(page.locator(".content-error-boundary")).toHaveCount(0)

  // The connection coming back is a try of its own here too.
  file.broken = true
  await audio.evaluate((node) => {
    node.load()
    node.play().catch(() => {})
  })
  await expect(recovery).toBeVisible()
  await page.context().setOffline(true)
  await expect(
    recovery.getByText("You're offline. This audio plays when you're back.", { exact: true }),
  ).toBeVisible()
  await page.context().setOffline(false)
  await expect(recovery).toHaveCount(0)
  await expect(audio).toBeVisible()

  // One without controls was never on the page: its failure puts nothing there.
  file.broken = true
  await audio.evaluate((node) => {
    node.controls = false
    node.load()
    return node.play().catch(() => {})
  })
  await expect.poll(() => audio.evaluate((node) => node.error?.code ?? 0)).toBe(4)
  await expect(recovery).toHaveCount(0)
})

// In the middle of its scroller: at an edge, the scroller itself would cut the area being measured.
const targetSize = async (locator) => {
  await locator.evaluate((node) => node.scrollIntoView({ block: "center" }))
  return hitExtent(locator)
}

const checkTarget = (size) => {
  expect.soft(size.hit.width).toBeGreaterThanOrEqual(43.5)
  expect.soft(size.hit.height).toBeGreaterThanOrEqual(43.5)
}

test("AUDIT-REST-D-types: the two type chips have 44px hit areas", async ({ mock, openApp }) => {
  await mock.dataset("not-news")
  const { page } = await deviceApp(openApp, air, { articleListLayout: "editorial" })
  await page.goto("/feed/41")
  await toggle(page).tap()
  for (const id of [702, 704]) {
    const size = await targetSize(badge(page, id))
    report("D-types", { id, ...size })
    checkTarget(size)
    // The larger area covers no other control.
    const covered = await badge(page, id).evaluate((chip) => {
      const rect = chip.getBoundingClientRect()
      const x = rect.x + rect.width / 2
      const y = rect.y + rect.height / 2
      return [...document.querySelectorAll("button, [role=button]")].filter((other) => {
        const area = other.getBoundingClientRect()
        return (
          other !== chip &&
          area.width > 0 &&
          area.left < x + 22 &&
          area.right > x - 22 &&
          area.top < y + 22 &&
          area.bottom > y - 22
        )
      }).length
    })
    expect(covered).toBe(0)
  }
})

test("AUDIT-REST-D-settings: switches and source links have 44px hit areas", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page } = await deviceApp(openApp, duo)
  await page.goto("/settings")
  const dialog = page.getByRole("dialog")
  const tabs = dialog.locator("[data-settings-tab-key]")
  await expect(tabs.first()).toBeVisible()
  const keys = await tabs.evaluateAll((all) => all.map((tab) => tab.dataset.settingsTabKey))
  let switches = 0
  for (const key of new Set(keys)) {
    await dialog.locator(`[data-settings-tab-key="${key}"]`).first().click()
    await page.waitForTimeout(300)
    for (const control of await dialog.getByRole("switch").all()) {
      if (await control.isVisible()) {
        const size = await targetSize(control)
        switches += 1
        if (size.hit.height < 43.5 || size.hit.width < 43.5) {
          report("D-switch-small", {
            key,
            row: await control.evaluate((node) => node.closest(".setting-row")?.textContent),
            ...size,
          })
        }
        checkTarget(size)
      }
    }
  }
  report("D-settings-switches", { measured: switches })
  expect(switches).toBeGreaterThan(0)
  await dialog.locator('[data-settings-tab-key="feeds"]').first().click()
  const links = dialog.locator(".feed-table a[href*='/feed/']")
  await expect(links.first()).toBeVisible()
  const shown = Math.min(await links.count(), 4)
  for (let index = 0; index < shown; index++) {
    const linkSize = await targetSize(links.nth(index))
    report("D-settings-source", linkSize)
    checkTarget(linkSize)
  }
})

for (const device of [duo, fold]) {
  test(`AUDIT-REST-D-search-${device.name}: Cancel and Search have 44px hit areas`, async ({
    openApp,
  }) => {
    const { page } = await deviceApp(openApp, device)
    await page.goto("/all")
    await page.getByRole("button", { name: "Search", exact: true }).last().tap()
    const dialog = page.locator(".search-modal")
    await expect(dialog).toBeVisible()
    for (const name of ["Cancel", "Search"]) {
      const size = await targetSize(dialog.getByRole("button", { name, exact: true }))
      report(`D-search-${device.name}`, { name, ...size })
      checkTarget(size)
    }
  })
}

// E: the selected row is painted and measured, text by text.
test("AUDIT-REST-E: every text of a selected read story passes AA, dark and light, six accents", async ({
  openApp,
}) => {
  test.setTimeout(180_000)
  for (const themeMode of themes) {
    for (const themeColor of ["Blue", "Red", "Orange", "Yellow", "Green", "Violet"]) {
      const { page, cdp } = await deviceApp(openApp, duo, {
        themeMode,
        themeColor,
        markReadBy: "view",
        articleListLayout: "editorial",
      })
      await page.goto("/all")
      const row = page.locator("a.article-entry.unread").first()
      const id = await row.getAttribute("data-entry-id")
      // Each turn reads one more story, so the next one can be below the screen; the list takes no
      // taps while it scrolls.
      await row.evaluate((node) => node.scrollIntoView({ block: "center" }))
      await expect
        .poll(() =>
          row.evaluate((node) => {
            const { left, top, width, height } = node.getBoundingClientRect()
            return node.contains(document.elementFromPoint(left + width / 2, top + height / 2))
          }),
        )
        .toBe(true)
      await row.tap()
      await expect(page.locator(`a.article-entry.selected[data-entry-id="${id}"]`)).toHaveClass(
        /\bread\b/,
      )
      const card = page.locator(".article-entry-card-shell.selected").first()
      await expect(card.locator(".article-entry-title")).toBeVisible()
      await page.waitForTimeout(400)
      const count = await card.evaluate((node) => {
        // Only what is painted on screen can be measured.
        // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
        const painted = (part) => {
          const range = document.createRange()
          range.selectNodeContents(part)
          const text = range.getBoundingClientRect()
          const own = part.getBoundingClientRect()
          const top = Math.max(text.top, own.top, 0)
          const left = Math.max(text.left, own.left, 0)
          return (
            Math.min(text.bottom, own.bottom, innerHeight) - top > 4 &&
            Math.min(text.right, own.right, innerWidth) - left > 4
          )
        }
        const texts = [...node.querySelectorAll("*")].filter(
          (part) =>
            painted(part) &&
            [...part.childNodes].some(
              (child) => child.nodeType === Node.TEXT_NODE && child.textContent.trim(),
            ),
        )
        for (const [index, part] of texts.entries()) {
          part.dataset.auditText = index
        }
        return texts.length
      })
      expect(count).toBeGreaterThan(1)
      const ratios = []
      for (let index = 0; index < count; index++) {
        const ratio = await paintedContrast(page, `[data-audit-text="${index}"]`)
        ratios.push(Math.round(ratio * 100) / 100)
      }
      report("E", { themeMode, themeColor, lowest: Math.min(...ratios) })
      expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5)
      if (themeColor === "Blue") {
        await shoot(cdp, duo, `E-${themeMode}`)
      }
      await page.context().close()
    }
  }
})

test.describe("first-run card", () => {
  test.use({ appTour: true })
  for (const device of [duo, fold]) {
    test(`AUDIT-REST-F-${device.name}: the tour card fits inside the content page`, async ({
      mock,
      openApp,
    }) => {
      await mock.dataset("morning")
      for (const themeMode of themes) {
        const { page, cdp } = await deviceApp(openApp, device, { themeMode })
        await page.goto("/")
        const tour = page.getByTestId("app-tour")
        const rail = page.getByTestId("medium-navigation-rail")
        await expect(tour).toBeVisible()
        const card = await box(tour)
        const nav = await box(rail)
        const measured = {
          gap: card.left - nav.right,
          right: card.right,
          bottom: device.height - card.bottom,
        }
        report(`F-${device.name}-${themeMode}`, measured)
        await shoot(cdp, device, `F-${themeMode}`)
        expect.soft(measured.gap).toBeCloseTo(12, 0)
        expect.soft(measured.bottom).toBeCloseTo(12 + (device.bottom ?? 0), 0)
        expect.soft(measured.right).toBeLessThanOrEqual(device.fold)
      }
    })
  }
  for (const device of [air, duoClosed]) {
    test(`AUDIT-REST-F-${device.name}: on a phone the tour card stays where it was`, async ({
      mock,
      openApp,
    }) => {
      await mock.dataset("morning")
      const { page } = await deviceApp(openApp, device)
      await page.goto("/")
      const tour = page.getByTestId("app-tour")
      await expect(tour).toBeVisible()
      await page.waitForTimeout(400)
      const card = await box(tour)
      const usable = device.width - Math.max(12, device.right ?? 0)
      report(`F-${device.name}`, { left: card.left, right: card.right, usable })
      // Centred between the margins, never wider than them.
      expect(card.left).toBeGreaterThanOrEqual(12)
      expect(card.right).toBeLessThanOrEqual(usable)
      expect(Math.abs(card.left - 12 - (usable - card.right))).toBeLessThanOrEqual(1)
    })
  }
})

// G: folding and unfolding in the middle of a long story keeps the line being read.
const firstLine = (scroller) =>
  scroller.evaluate((node) => {
    const { top } = node.getBoundingClientRect()
    const walker = document.createTreeWalker(
      node.querySelector(".article-body"),
      NodeFilter.SHOW_TEXT,
    )
    const range = document.createRange()
    let position = 0
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      for (let index = 0; index < text.length; index++) {
        range.setStart(text, index)
        range.setEnd(text, index + 1)
        const rect = range.getBoundingClientRect()
        if (rect.height > 0 && rect.top + rect.height / 2 >= top) {
          return {
            character: position + index,
            gap: rect.top - top,
            line: Number.parseFloat(getComputedStyle(text.parentElement).lineHeight),
          }
        }
      }
      position += text.length
    }
    return null
  })

// Where one character of the story stands now, under the top of the reading area.
const gapOf = (scroller, character) =>
  scroller.evaluate((node, character) => {
    const walker = document.createTreeWalker(
      node.querySelector(".article-body"),
      NodeFilter.SHOW_TEXT,
    )
    let position = 0
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (character < position + text.length) {
        const range = document.createRange()
        range.setStart(text, character - position)
        range.setEnd(text, character - position + 1)
        return range.getBoundingClientRect().top - node.getBoundingClientRect().top
      }
      position += text.length
    }
    return null
  }, character)

for (const [from, to] of [
  [duo, duoClosed],
  [duoClosed, duo],
  [fold, foldClosed],
  [foldClosed, fold],
]) {
  test(`AUDIT-REST-G-${from.name}: the line being read stays first through a fold and back`, async ({
    openApp,
  }) => {
    const { page, cdp } = await deviceApp(openApp, from)
    await page.goto("/all/entry/3")
    const scroller = page.locator(articleScroll).first()
    await expect(scroller.locator(".article-body p").first()).toBeAttached()
    await page.waitForTimeout(500)
    await scroller.evaluate((node) => {
      node.scrollTop = 760
    })
    // The reader notes the place once the scroll rests.
    await page.waitForTimeout(400)
    const first = await firstLine(scroller)
    for (const device of [to, from]) {
      await posture(cdp, device)
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(device.width)
      await page.waitForTimeout(800)
      const gap = await gapOf(scroller, first.character)
      report(`G-${from.name}-${device.name}`, { first, gap })
      expect(Math.abs(gap - first.gap)).toBeLessThanOrEqual(first.line)
    }
  })
}

import { expect, test } from "./support/fixtures.js"

/**
 * Reading extras on the compact reader (phone 390x844, Duo closed 466x678): the thin reading
 * progress line along the top edge, and "Listen" (Web Speech API) with its mini player. The
 * speech engine is stubbed in the page so the scenarios are deterministic and silent.
 */
const scrollReader = (page, top) =>
  page.evaluate((value) => {
    const scroller =
      document.querySelector(".article-content .simplebar-content-wrapper") ??
      document.querySelector(".article-content .adaptive-scroll-area-native")
    scroller.scrollTop = value
    return scroller.scrollTop
  }, top)

const fillScale = (page) =>
  page.locator(".reading-progress__fill").evaluate((element) => {
    const matrix = getComputedStyle(element).transform
    return matrix === "none" ? 0 : Number(matrix.slice(7, -1).split(",", 1)[0])
  })

const removeSpeech = () => {
  Object.defineProperty(globalThis, "speechSynthesis", { configurable: true, value: undefined })
}

const stubSpeech = () => {
  const spoken = []
  const state = { cancelled: 0 }
  class FakeUtterance extends EventTarget {
    constructor(text) {
      super()
      this.text = text
      this.lang = ""
      this.voice = null
    }
  }
  const synth = {
    cancel: () => {
      state.cancelled += 1
    },
    getVoices: () => [{ default: true, lang: "en-US", localService: true, name: "Stub" }],
    speak: (utterance) => spoken.push(utterance),
  }
  // Screen locks held now: Listen keeps the screen on only while it speaks.
  const locks = new Set()
  Object.defineProperty(navigator, "wakeLock", {
    configurable: true,
    value: {
      request: async () => {
        const lock = { release: async () => void locks.delete(lock) }
        locks.add(lock)
        return lock
      },
    },
  })
  globalThis.__speech = { locks, spoken, state }
  Object.defineProperty(globalThis, "speechSynthesis", { configurable: true, value: synth })
  globalThis.SpeechSynthesisUtterance = FakeUtterance
}

test("NF-READER-EXTRAS-1: reading progress line grows with the scroll and respects reduced motion", async ({
  openApp,
}) => {
  const { page, errors } = await openApp({
    path: "/all/entry/3",
    width: 390,
    height: 844,
    touch: true,
    // Classic reader: the line is checked against the classic bottom bar.
    settings: { markReadBy: "manually", immersiveReader: false },
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const bar = page.getByTestId("reading-progress")
  await page.locator(".article-body").waitFor()
  // The synthetic body can be borderline short at this width; make it clearly long.
  await page.evaluate(() => {
    document.querySelector(".article-body").style.minHeight = "4000px"
  })
  await expect(bar).toHaveAttribute("data-active", "true")

  await test.step("it is a decorative 3px line on the top edge, clear of the bottom bar", async () => {
    await expect(bar).toHaveAttribute("aria-hidden", "true")
    const box = await bar.boundingBox()
    const actionBar = await page.getByTestId("reader-action-bar").boundingBox()
    expect(box.height).toBeLessThanOrEqual(4)
    const content = await page.locator(".article-content").boundingBox()
    expect(Math.abs(box.y - content.y)).toBeLessThan(1)
    expect(box.y + box.height).toBeLessThan(actionBar.y)
    expect(await fillScale(page)).toBe(0)
    const transition = await bar.evaluate((element) => getComputedStyle(element).transitionDuration)
    expect(Number.parseFloat(transition)).toBeLessThan(0.001)
  })

  await test.step("scrolling the article moves the fill forward", async () => {
    await scrollReader(page, 600)
    await expect.poll(() => fillScale(page)).toBeGreaterThan(0.05)
    const partway = await fillScale(page)
    await scrollReader(page, 100_000)
    await expect.poll(() => fillScale(page)).toBeGreaterThan(partway)
    await expect.poll(() => fillScale(page)).toBeGreaterThan(0.99)
  })

  await test.step("a short article shows no line", async () => {
    await page.evaluate(() => {
      const body = document.querySelector(".article-body")
      body.style.minHeight = "0"
      body.style.maxHeight = "200px"
      body.style.overflow = "hidden"
    })
    await expect(bar).toHaveAttribute("data-active", "false")
  })

  expect(errors).toEqual([])
})

test("NF-READER-EXTRAS-2: Listen is hidden without speech support and drives a mini player with it", async ({
  openApp,
}) => {
  await test.step("no speechSynthesis: no Listen entry", async () => {
    const { context, page, errors } = await openApp({
      path: "",
      width: 466,
      height: 678,
      touch: true,
      settings: { markReadBy: "manually" },
    })
    await context.addInitScript(removeSpeech)
    await page.goto("/all/entry/3")
    const bar = page.getByTestId("reader-rail")
    await bar.getByRole("button", { name: "More actions", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: "More", exact: true })
    await expect(sheet.getByRole("button", { name: "Open source link in new tab" })).toBeVisible()
    await expect(sheet.getByRole("button", { name: "Listen" })).toHaveCount(0)
    expect(errors).toEqual([])
  })

  const { context, page, errors } = await openApp({
    path: "",
    width: 466,
    height: 678,
    touch: true,
    settings: { markReadBy: "manually" },
  })
  await context.addInitScript(stubSpeech)
  await page.goto("/all/entry/3")
  const bar = page.getByTestId("reader-rail")
  const player = page.getByTestId("reader-speech-player")

  await test.step("Listen in the More sheet starts speech and shows the mini player", async () => {
    await expect(player).toHaveCount(0)
    await bar.getByRole("button", { name: "More actions", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: "More", exact: true })
    await sheet.getByRole("button", { name: "Listen" }).click()
    await expect(sheet).toBeHidden()
    await expect(player).toBeVisible()
    await expect.poll(() => page.evaluate(() => globalThis.__speech.spoken.length)).toBe(1)
  })

  await test.step("controls are 44px targets and the player stays clear of the rail", async () => {
    for (const name of ["Previous paragraph", "Pause", "Next paragraph", "Stop listening"]) {
      const box = await player.getByRole("button", { name }).boundingBox()
      expect(box.width).toBeGreaterThanOrEqual(43.5)
      expect(box.height).toBeGreaterThanOrEqual(43.5)
    }
    const playerBox = await player.boundingBox()
    // The immersive rail runs down the trailing edge: the player must not cover any of it.
    const railBox = await bar.boundingBox()
    const apart =
      playerBox.x + playerBox.width <= railBox.x + 0.5 ||
      playerBox.y + playerBox.height <= railBox.y + 0.5 ||
      railBox.y + railBox.height <= playerBox.y + 0.5
    expect(apart).toBe(true)
    expect(playerBox.x).toBeGreaterThanOrEqual(0)
    expect(playerBox.x + playerBox.width).toBeLessThanOrEqual(466)
  })

  await test.step("speech chains in short chunks of the article text", async () => {
    await page.evaluate(() => {
      globalThis.__speech.spoken[0].dispatchEvent(new Event("end"))
    })
    await expect.poll(() => page.evaluate(() => globalThis.__speech.spoken.length)).toBe(2)
    const texts = await page.evaluate(() => globalThis.__speech.spoken.map(({ text }) => text))
    expect(texts.every((text) => text.length > 0 && text.length <= 200)).toBe(true)
  })

  const heldLocks = () => page.evaluate(() => globalThis.__speech.locks.size)

  await test.step("pause cancels and resume speaks the same chunk again", async () => {
    const before = await page.evaluate(() => globalThis.__speech.spoken.length)
    await expect.poll(heldLocks).toBe(1)
    await player.getByRole("button", { name: "Pause" }).click()
    await expect.poll(heldLocks).toBe(0)
    await player.getByRole("button", { name: "Resume" }).click()
    await expect.poll(heldLocks).toBe(1)
    await expect.poll(() => page.evaluate(() => globalThis.__speech.spoken.length)).toBe(before + 1)
    const texts = await page.evaluate(() => globalThis.__speech.spoken.map(({ text }) => text))
    expect(texts.at(-1)).toBe(texts.at(-2))
  })

  await test.step("skipping a paragraph jumps ahead", async () => {
    const before = await page.evaluate(() => globalThis.__speech.spoken.length)
    const position = async () =>
      Number.parseInt((await player.getByRole("status").textContent()) ?? "0", 10)
    const positionBefore = await position()
    await player.getByRole("button", { name: "Next paragraph" }).click()
    await expect.poll(() => page.evaluate(() => globalThis.__speech.spoken.length)).toBe(before + 1)
    await expect.poll(position).toBe(positionBefore + 1)
  })

  await test.step("changing article stops speech and removes the player", async () => {
    const cancelledBefore = await page.evaluate(() => globalThis.__speech.state.cancelled)
    await bar.getByRole("button", { name: "Next article" }).click()
    await expect(player).toHaveCount(0)
    expect(await page.evaluate(() => globalThis.__speech.state.cancelled)).toBeGreaterThan(
      cancelledBefore,
    )
  })

  await test.step("Stop closes the player", async () => {
    await bar.getByRole("button", { name: "More actions", exact: true }).click()
    await page
      .getByRole("dialog", { name: "More", exact: true })
      .getByRole("button", { name: "Listen" })
      .click()
    await expect(player).toBeVisible()
    await player.getByRole("button", { name: "Stop listening" }).click()
    await expect(player).toHaveCount(0)
    await expect.poll(heldLocks).toBe(0)
  })

  expect(errors).toEqual([])
})

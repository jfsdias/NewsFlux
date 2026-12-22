import assert from "node:assert/strict"
import test from "node:test"

const {
  deriveReaderTint,
  resolveBodyLinkColor,
  fitReaderRail,
  getReaderBarRoom,
  isReaderBarLayout,
  deriveReaderTints,
  PULL_TO_NEXT_THRESHOLD,
  READER_MIN_CONTRAST,
  resolvePullToNext,
  resolveReaderRailOrder,
  resolveWideScreenMode,
  shouldShowReaderCoach,
  WIDE_SCREEN_MIN_WIDTH,
} = await import(new URL("immersive-reader.js", import.meta.url))
const { contrastRatio, fallbackTint, hexToRgb, srgbToOklch } = await import(
  new URL("card-tint.js", import.meta.url)
)

// Card tints (Catch up), vivid image colours and edge cases.
const SAMPLES = [
  "#3A2A1F",
  "#1E2B3C",
  "#24331F",
  "#402030",
  "#000000",
  "#FFFFFF",
  "#FFD400",
  "#00FFFF",
  "#FF0000",
  "#7A7A7A",
  [224, 122, 79],
  [112, 74, 140],
  { l: 0.6, c: 0.3, h: 140 },
  ...[1, 2, 3, 4, 5, 6].map((feedId) => fallbackTint(feedId).tint),
]

for (const polarity of ["dark", "light"]) {
  test(`every ${polarity} reading tint keeps text, muted text and links at AA or better`, () => {
    for (const sample of SAMPLES) {
      const tint = deriveReaderTint(sample, polarity)
      const background = hexToRgb(tint.background)
      for (const [role, colour] of [
        ["text", tint.text],
        ["muted", tint.muted],
        ["link", tint.link],
      ]) {
        const ratio = contrastRatio(background, hexToRgb(colour))
        assert.ok(
          ratio >= READER_MIN_CONTRAST,
          `${polarity} ${JSON.stringify(sample)} ${role}: ${ratio.toFixed(2)}`,
        )
        assert.equal(Number(ratio.toFixed(6)), Number(tint.contrast[role].toFixed(6)))
      }
    }
  })
}

test("the dark tint is a deep, muted tone of the image's hue", () => {
  const tint = deriveReaderTint("#3A6EA5", "dark")
  const oklch = srgbToOklch(hexToRgb(tint.background))
  assert.ok(oklch.l >= 0.16 && oklch.l <= 0.24, `L ${oklch.l}`)
  assert.ok(oklch.c <= 0.046, `C ${oklch.c}`)
  const sourceHue = srgbToOklch(hexToRgb("#3A6EA5")).h
  assert.ok(Math.abs(oklch.h - sourceHue) < 12, `hue ${oklch.h} vs ${sourceHue}`)
  // Body text comfortably beyond AA on the darkest and the lightest dark tint.
  assert.ok(tint.contrast.text >= 10, `text ${tint.contrast.text}`)
})

test("the light tint is a pale wash, never a grey block", () => {
  const tint = deriveReaderTint("#3A6EA5", "light")
  const oklch = srgbToOklch(hexToRgb(tint.background))
  assert.ok(oklch.l >= 0.94, `L ${oklch.l}`)
  assert.ok(oklch.c > 0.005, `C ${oklch.c}`)
})

test("a vivid, bright colour is clamped down rather than read on", () => {
  const tint = deriveReaderTint("#FFD400", "dark")
  const oklch = srgbToOklch(hexToRgb(tint.background))
  assert.ok(oklch.l <= 0.24)
  assert.ok(oklch.c <= 0.046)
})

test("both polarities come together for CSS to choose from", () => {
  const tints = deriveReaderTints("#24331F")
  assert.deepEqual(Object.keys(tints), ["dark", "light"])
  assert.notEqual(tints.dark.background, tints.light.background)
})

test("wide-screen mode resolution", () => {
  const wide = WIDE_SCREEN_MIN_WIDTH
  assert.equal(resolveWideScreenMode({ mode: "fill", readerWidth: 951 }), "fill")
  assert.equal(resolveWideScreenMode({ mode: "bars", readerWidth: 951 }), "bars")
  assert.equal(resolveWideScreenMode({ mode: "blurred", readerWidth: 951 }), "blurred")
  // Narrow readers always fill; the column already spans the screen.
  assert.equal(resolveWideScreenMode({ mode: "bars", readerWidth: 678 }), "fill")
  assert.equal(resolveWideScreenMode({ mode: "blurred", readerWidth: wide - 1 }), "fill")
  assert.equal(resolveWideScreenMode({ mode: "bars", readerWidth: wide }), "bars")
  // Unknown or missing values fall back to the default.
  assert.equal(resolveWideScreenMode({ mode: "letterbox", readerWidth: 951 }), "fill")
  assert.equal(resolveWideScreenMode({ readerWidth: 951 }), "fill")
  assert.equal(resolveWideScreenMode({ mode: "bars", readerWidth: Number.NaN }), "fill")
  // Nothing to blur, or a display that asks for less transparency.
  assert.equal(
    resolveWideScreenMode({ mode: "blurred", readerWidth: 951, hasImage: false }),
    "fill",
  )
  assert.equal(
    resolveWideScreenMode({ mode: "blurred", readerWidth: 951, reducedTransparency: true }),
    "fill",
  )
  assert.equal(
    resolveWideScreenMode({ mode: "bars", readerWidth: 951, reducedTransparency: true }),
    "bars",
  )
})

test("rail action order", () => {
  assert.deepEqual(resolveReaderRailOrder({ canSummarize: true, canShare: true }), [
    "next",
    "star",
    "status",
    "fetch",
    "summarize",
    "text",
    "share",
    "more",
  ])
  assert.deepEqual(resolveReaderRailOrder({ canSummarize: false, canShare: false }), [
    "next",
    "star",
    "status",
    "fetch",
    "text",
    "open",
    "more",
  ])
  assert.deepEqual(resolveReaderRailOrder(), [
    "next",
    "star",
    "status",
    "fetch",
    "text",
    "open",
    "more",
  ])
  // More is always last, Fetch stays on the rail, and Summarize never shows without AI.
  for (const canSummarize of [true, false]) {
    for (const canShare of [true, false]) {
      const order = resolveReaderRailOrder({ canShare, canSummarize })
      assert.equal(order.at(-1), "more")
      assert.equal(order.at(0), "next")
      assert.equal(order.includes("fetch"), true)
      assert.equal(order.includes("summarize"), canSummarize)
      const { visible, overflow } = fitReaderRail(order, 327)
      assert.equal(visible.length, 7)
      assert.deepEqual(overflow, canSummarize ? [canShare ? "share" : "open"] : [])
      assert.ok(visible.length * 44 + (visible.length - 1) * 2 <= 669 - 342 - 6)
    }
  }
})

test("pull to next arms only past the threshold, at the end, with somewhere to go", () => {
  const base = { atEnd: true, canNavigate: true }
  assert.deepEqual(resolvePullToNext({ ...base, distance: 0 }), { progress: 0, armed: false })
  assert.deepEqual(resolvePullToNext({ ...base, distance: -40 }), { progress: 0, armed: false })
  const half = resolvePullToNext({ ...base, distance: PULL_TO_NEXT_THRESHOLD })
  assert.equal(half.progress, 0.5)
  assert.equal(half.armed, false)
  assert.deepEqual(resolvePullToNext({ ...base, distance: PULL_TO_NEXT_THRESHOLD * 2 }), {
    progress: 1,
    armed: true,
  })
  assert.deepEqual(resolvePullToNext({ ...base, distance: 1000 }), { progress: 1, armed: true })
  assert.equal(resolvePullToNext({ ...base, atEnd: false, distance: 1000 }).armed, false)
  assert.equal(resolvePullToNext({ ...base, canNavigate: false, distance: 1000 }).armed, false)
  assert.equal(resolvePullToNext({ ...base, distance: Number.NaN }).progress, 0)
})

test("the coach mark shows once, on the immersive reader only", () => {
  assert.equal(shouldShowReaderCoach({ immersive: true, seen: false }), true)
  assert.equal(shouldShowReaderCoach({ immersive: true, seen: true }), false)
  assert.equal(shouldShowReaderCoach({ immersive: false, seen: false }), false)
})

test("body links retain story hue only at AA contrast on each reader surface", () => {
  for (const [bodyBg, themeLink] of [
    ["#181818", "#cfcdc9"],
    ["#000000", "#d2d0cd"],
    ["#ffffff", "#3e4856"],
    ["#f4ecd8", "#8a3a0f"],
    ["#15110c", "#e0a35f"],
  ]) {
    const { l } = srgbToOklch(hexToRgb(themeLink))
    const theme = { bodyBg, themeLink, themeLinkLightness: l }
    assert.equal(resolveBodyLinkColor({ ...theme, storyHue: null }), themeLink)
    for (const storyHue of [0, 60, 120, 240, 300]) {
      const link = resolveBodyLinkColor({ ...theme, storyHue })
      assert.ok(contrastRatio(hexToRgb(link), hexToRgb(bodyBg)) >= 4.5)
      assert.notEqual(link, themeLink)
    }
    assert.equal(
      resolveBodyLinkColor({ ...theme, storyHue: 60, themeLinkLightness: 1 - l }),
      themeLink,
    )
  }
})

test("short segments retain Next, Text and More and promote overflow in priority order", () => {
  const order = resolveReaderRailOrder({ canSummarize: true, canShare: true })
  for (let slots = 1; slots <= 9; slots += 1) {
    const { visible, overflow } = fitReaderRail(order, slots * 46 + 4)
    assert.deepEqual(
      overflow,
      ["star", "status", "summarize", "fetch", "share"].slice(Math.max(0, slots - 3)),
    )
    assert.deepEqual(
      visible,
      order.filter((key) => !overflow.includes(key)),
    )
  }
})

test("the bottom bar is for readers up to 520px in windows taller than 480px", () => {
  for (const [readerWidth, windowHeight, expected] of [
    [420, 912, true],
    [416, 657, true],
    [466, 678, true],
    // One page of the open Duo, whatever the window's width.
    [475, 669, true],
    [520, 700, true],
    [521, 700, false],
    [616, 816, false],
    [420, 480, false],
  ]) {
    assert.equal(isReaderBarLayout({ readerWidth, windowHeight }), expected, `${readerWidth}`)
  }
})

test("the bottom bar folds actions into More by its width, never below 44px each", () => {
  const order = resolveReaderRailOrder({ canShare: true, canSummarize: true })
  for (const width of [320, 360, 390, 416, 420, 466, 475]) {
    const { visible } = fitReaderRail(order, getReaderBarRoom(width))
    // 10px inset, 4px padding and a 1px border on both sides, 2px between buttons.
    const room = width - 30 - (visible.length - 1) * 2
    assert.ok(room / visible.length >= 44, `${width}: ${visible.length} buttons`)
    assert.ok(visible.includes("next") && visible.includes("more"), `${width}`)
  }
  assert.equal(fitReaderRail(order, getReaderBarRoom(416)).visible.length, 8)
})

import assert from "node:assert/strict"
import test from "node:test"

const {
  resolveBodyLinkColor,
  fitReaderRail,
  fitWordedRail,
  getReaderBarRoom,
  isReaderBarLayout,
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
    [475, 751, true],
    [466, 678, true],
    // One page of the open Duo, whatever the window's width.
    [475, 669, true],
    [520, 700, true],
    [521, 700, false],
    [704, 933, false],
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

test("the bottom bar ends with Save, the side rail keeps it after Next", () => {
  assert.deepEqual(resolveReaderRailOrder({ bar: true, canShare: true, canSummarize: true }), [
    "next",
    "status",
    "fetch",
    "summarize",
    "text",
    "share",
    "more",
    "star",
  ])
  assert.deepEqual(resolveReaderRailOrder({ bar: true }), [
    "next",
    "status",
    "fetch",
    "text",
    "open",
    "more",
    "star",
  ])
})

test("the labelled Save pill keeps every button 44px, folding Share, Fetch, then Summarize", () => {
  const order = resolveReaderRailOrder({ bar: true, canShare: true, canSummarize: true })
  const fit = (width, pillWidth) =>
    fitReaderRail(order, getReaderBarRoom(width), { bar: true, pillWidth })
  // iPhone Air: seven 44px buttons and a 75px pill in a bar with 390px of content.
  assert.deepEqual(fit(420, 75), { visible: order, overflow: [], pill: true })
  assert.deepEqual(fit(420, 82).overflow, [])
  assert.deepEqual(fit(420, 83).overflow, ["share"])
  assert.deepEqual(fit(390, 75).overflow, ["share"])
  assert.deepEqual(fit(360, 75).overflow, ["fetch", "share"])
  assert.deepEqual(fit(320, 75).overflow, ["summarize", "fetch", "share"])
  for (const width of [320, 360, 390, 416, 420, 466, 475, 520]) {
    for (const pillWidth of [72, 84, 110]) {
      const { pill, visible } = fit(width, pillWidth)
      assert.ok(pill, `${width}/${pillWidth}`)
      // The bar's content is its width less the insets, padding and border (30px).
      assert.ok((visible.length - 1) * 44 + pillWidth <= width - 30, `${width}/${pillWidth}`)
      for (const key of ["next", "text", "more", "star"]) {
        assert.ok(visible.includes(key), `${width}/${pillWidth}: ${key}`)
      }
    }
  }
})

test("Save is a round button where its label would push out a button that never folds", () => {
  const order = resolveReaderRailOrder({ bar: true, canShare: true, canSummarize: true })
  const narrow = fitReaderRail(order, getReaderBarRoom(240), { bar: true, pillWidth: 90 })
  assert.equal(narrow.pill, false)
  assert.equal(narrow.visible.at(-1), "star")
  assert.deepEqual(narrow.visible, ["next", "text", "more", "star"])
  // Unmeasured, it is round too.
  assert.equal(fitReaderRail(order, getReaderBarRoom(420), { bar: true }).pill, false)
})

test("a rail with words folds by cell height, and drops them when four cells do not fit", () => {
  const order = resolveReaderRailOrder({ canShare: true, canSummarize: true })
  // Eight cells of 74px, 8px apart, are 648px; 4px apart, 620px.
  assert.deepEqual(fitWordedRail(order, 648), { visible: order, overflow: [], gap: 8 })
  assert.deepEqual(fitWordedRail(order, 620), { visible: order, overflow: [], gap: 4 })
  assert.deepEqual(fitWordedRail(order, 619).overflow, ["share"])
  assert.deepEqual(fitWordedRail(order, 500).overflow, ["fetch", "share"])
  assert.deepEqual(fitWordedRail(order, 430).overflow, ["status", "fetch", "share"])
  assert.deepEqual(fitWordedRail(order, 310), {
    visible: ["next", "star", "text", "more"],
    overflow: ["summarize", "status", "fetch", "share"],
    gap: 4,
  })
  assert.equal(fitWordedRail(order, 307), null)
})

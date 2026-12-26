import assert from "node:assert/strict"
import test from "node:test"

const { detectVerticalFold } = await import(new URL("desk-posture.js", import.meta.url))
const {
  hasTouchscreen,
  hasViewportSegmentsApi,
  isBookFoldWindow,
  isIPhone,
  isSyntheticBookFold,
  readWindowSegments,
  setNativeFold,
  syntheticFoldSegments,
} = await import(new URL("book-fold.js", import.meta.url))

// The iPhone Duo open flat in landscape, the app full screen (the owner's capture: 951x669 CSS px).
const DUO_FULL = {
  iPhone: true,
  touch: true,
  width: 951,
  height: 669,
  screenWidth: 951,
  screenHeight: 669,
}

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1"
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 16; Pixel Fold) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"
const IPAD_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15"
const WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"

const fakeWindow = ({
  width,
  height,
  screenWidth,
  screenHeight,
  coarse = true,
  maxTouchPoints = coarse ? 5 : 0,
  userAgent = IPHONE_UA,
  platform = "iPhone",
  viewport,
}) => ({
  innerWidth: width,
  innerHeight: height,
  screen: { width: screenWidth, height: screenHeight },
  navigator: { maxTouchPoints, userAgent, platform },
  matchMedia: (query) => ({ matches: query === "(any-pointer: coarse)" && coarse }),
  ...(viewport === undefined ? {} : { viewport }),
})

test("BOOK-FOLD-1: the open iPhone Duo, full screen in landscape, gets the fold", () => {
  assert.equal(isBookFoldWindow(DUO_FULL), true)
  // iOS reports the screen in portrait whatever the rotation.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, screenWidth: 669, screenHeight: 951 }), true)
  // In a Safari tab the toolbars take some height; the window still spans the screen's width.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, height: 600 }), true)
  // Only the Duo's screen (within 2px): another foldable-sized screen is not the Duo's.
  for (const [long, short] of [
    [880, 600],
    [1100, 760],
    [951, 720],
    [954, 669],
  ]) {
    assert.equal(
      isBookFoldWindow({
        ...DUO_FULL,
        width: long,
        height: Math.min(669, short),
        screenWidth: short,
        screenHeight: long,
      }),
      false,
      `${long}x${short}`,
    )
  }
})

test("BOOK-FOLD-2: the synthetic segments meet at the middle and read as a vertical fold", () => {
  const segments = syntheticFoldSegments({ width: 951, height: 669 })
  assert.deepEqual(segments, [
    { x: 0, y: 0, width: 475.5, height: 669 },
    { x: 475.5, y: 0, width: 475.5, height: 669 },
  ])
  assert.deepEqual(detectVerticalFold(segments), {
    leftWidth: 475.5,
    hingeLeft: 475.5,
    hingeWidth: 0,
    rightLeft: 475.5,
    rightWidth: 475.5,
  })
})

test("BOOK-FOLD-3: no iPad gets the fold, whatever its window", () => {
  for (const [width, height, label] of [
    [1024, 768, "iPad 9.7in"],
    [1133, 744, "iPad mini"],
    [1180, 820, "iPad Air"],
    [1366, 1024, "iPad Pro 12.9in"],
  ]) {
    assert.equal(
      isBookFoldWindow({
        ...DUO_FULL,
        width,
        height,
        screenWidth: height,
        screenHeight: width,
      }),
      false,
      label,
    )
  }
  // A Stage Manager window of the Duo's size on an iPad Air: the screen is not the Duo's.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, screenWidth: 820, screenHeight: 1180 }), false)
})

test("BOOK-FOLD-4: a Mac never gets the fold", () => {
  // No touch screen, even in a window of the Duo's size on a screen of that size.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, touch: false }), false)
  // A MacBook screen is far wider than the band.
  assert.equal(
    isBookFoldWindow({
      ...DUO_FULL,
      touch: false,
      width: 1440,
      height: 900,
      screenWidth: 1440,
      screenHeight: 900,
    }),
    false,
  )
  // A 951x669 window on a 1440x900 screen does not cover it.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, screenWidth: 1440, screenHeight: 900 }), false)
})

test("BOOK-FOLD-5: a Split View or Slide Over window on the Duo does not get the fold", () => {
  for (const width of [384, 467, 475, 600, 900]) {
    assert.equal(isBookFoldWindow({ ...DUO_FULL, width }), false, `${width}x669`)
  }
  // Taller than the screen is not a real window: rejected rather than guessed.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, height: 700 }), false)
  // A window much shorter than the screen (not just Safari's toolbars) does not cover it.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, height: 560 }), false)
})

test("BOOK-FOLD-6: portrait never gets the fold", () => {
  assert.equal(isBookFoldWindow({ ...DUO_FULL, width: 669, height: 951 }), false)
  assert.equal(
    isBookFoldWindow({ ...DUO_FULL, width: 669, height: 951, screenWidth: 669, screenHeight: 951 }),
    false,
  )
  // Square or missing sizes are not landscape either.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, width: 669, height: 669 }), false)
  assert.equal(isBookFoldWindow({ ...DUO_FULL, width: undefined }), false)
})

test("BOOK-FOLD-7: where the Viewport Segments API exists, the real segments decide", () => {
  // One segment is no fold, on any device but the Duo (BOOK-FOLD-15).
  for (const userAgent of [ANDROID_UA, WINDOWS_UA, IPAD_UA]) {
    const flat = fakeWindow({
      width: 951,
      height: 669,
      screenWidth: 951,
      screenHeight: 669,
      userAgent,
      platform: "",
      viewport: { segments: [{ x: 0, y: 0, width: 951, height: 669 }] },
    })
    assert.equal(hasViewportSegmentsApi(flat), true)
    assert.equal(isSyntheticBookFold(flat), false)
    assert.equal(readWindowSegments(flat), null)
  }

  const surfaceDuo = fakeWindow({
    width: 1114,
    height: 720,
    screenWidth: 1114,
    screenHeight: 720,
    viewport: {
      segments: [
        { x: 0, y: 0, width: 540, height: 720 },
        { x: 574, y: 0, width: 540, height: 720 },
      ],
    },
  })
  assert.deepEqual(readWindowSegments(surfaceDuo), {
    segments: [
      { x: 0, y: 0, width: 540, height: 720 },
      { x: 574, y: 0, width: 540, height: 720 },
    ],
    synthetic: false,
  })
})

test("BOOK-FOLD-8: readWindowSegments reads a WebKit window", () => {
  const duo = fakeWindow({ width: 951, height: 669, screenWidth: 669, screenHeight: 951 })
  assert.equal(hasViewportSegmentsApi(duo), false)
  assert.equal(hasTouchscreen(duo), true)
  assert.deepEqual(readWindowSegments(duo), {
    segments: syntheticFoldSegments({ width: 951, height: 669 }),
    synthetic: true,
  })
  assert.equal(
    readWindowSegments(
      fakeWindow({ width: 384, height: 669, screenWidth: 669, screenHeight: 951 }),
    ),
    null,
  )
  assert.equal(
    readWindowSegments(
      fakeWindow({ width: 951, height: 669, screenWidth: 951, screenHeight: 669, coarse: false }),
    ),
    null,
  )
  // A touch point alone (a browser that reports a fine pointer) is still a touch screen.
  assert.equal(
    hasTouchscreen(
      fakeWindow({
        width: 951,
        height: 669,
        screenWidth: 951,
        screenHeight: 669,
        coarse: false,
        maxTouchPoints: 5,
      }),
    ),
    true,
  )
  assert.equal(readWindowSegments(), null)
})

test("BOOK-FOLD-9: isIPhone reads the user agent and the platform, never Android", () => {
  assert.equal(isIPhone({ navigator: { userAgent: IPHONE_UA, platform: "iPhone" } }), true)
  // A home-screen app or a UA override still reports the platform.
  assert.equal(isIPhone({ navigator: { userAgent: "", platform: "iPhone" } }), true)
  assert.equal(isIPhone({ navigator: { userAgent: IPAD_UA, platform: "MacIntel" } }), false)
  assert.equal(isIPhone({ navigator: { userAgent: ANDROID_UA, platform: "Linux armv8l" } }), false)
  // An Android user agent wins over a stray "iPhone" token.
  assert.equal(
    isIPhone({ navigator: { userAgent: `${ANDROID_UA} iPhone`, platform: "iPhone" } }),
    false,
  )
  assert.equal(isIPhone({ navigator: { userAgent: WINDOWS_UA, platform: "Win32" } }), false)
  assert.equal(isIPhone({}), false)
  assert.equal(isIPhone(), false)
})

/*
 * BOOK-FOLD-10: the review's counterexamples (PR #452, review of cf244311, heuristic.log): windows
 * the size of the Duo's, without the Viewport Segments API, that are not the Duo. None gets the
 * synthetic fold, so none splits.
 */
test("BOOK-FOLD-10: an ordinary 951x720 touch screen without the API does not get the fold", () => {
  const generic = fakeWindow({
    width: 951,
    height: 669,
    screenWidth: 951,
    screenHeight: 720,
    userAgent: WINDOWS_UA,
    platform: "Win32",
  })
  assert.equal(hasTouchscreen(generic), true)
  assert.equal(isSyntheticBookFold(generic), false)
  assert.equal(readWindowSegments(generic), null)
  // Even if it claimed to be an iPhone, its screen is not the Duo's.
  const claimsIPhone = fakeWindow({ width: 951, height: 669, screenWidth: 951, screenHeight: 720 })
  assert.equal(readWindowSegments(claimsIPhone), null)
})

test("BOOK-FOLD-11: an Android device without the API does not get the fold", () => {
  for (const [screenWidth, screenHeight] of [
    [951, 669],
    [669, 951],
    [951, 720],
  ]) {
    const android = fakeWindow({
      width: 951,
      height: 669,
      screenWidth,
      screenHeight,
      userAgent: ANDROID_UA,
      platform: "Linux armv8l",
    })
    assert.equal(isSyntheticBookFold(android), false, `${screenWidth}x${screenHeight}`)
    assert.equal(readWindowSegments(android), null, `${screenWidth}x${screenHeight}`)
  }
})

test("BOOK-FOLD-12: an iPad in Split View does not get the fold", () => {
  for (const [width, height, screenWidth, screenHeight] of [
    // Split View halves and two thirds on an iPad Air (820x1180) and an iPad Pro 11in (834x1194).
    [590, 820, 820, 1180],
    [951, 669, 820, 1180],
    [678, 834, 834, 1194],
    [951, 669, 1194, 834],
  ]) {
    const ipad = fakeWindow({
      width,
      height,
      screenWidth,
      screenHeight,
      userAgent: IPAD_UA,
      platform: "MacIntel",
    })
    assert.equal(
      readWindowSegments(ipad),
      null,
      `${width}x${height} on ${screenWidth}x${screenHeight}`,
    )
  }
})

test("BOOK-FOLD-13: a desktop browser resized to the Duo's window does not get the fold", () => {
  for (const [screenWidth, screenHeight, coarse] of [
    [1920, 1080, false],
    [1920, 1080, true],
    [951, 669, false],
  ]) {
    const desktop = fakeWindow({
      width: 951,
      height: 669,
      screenWidth,
      screenHeight,
      coarse,
      userAgent: WINDOWS_UA,
      platform: "Win32",
    })
    assert.equal(readWindowSegments(desktop), null, `${screenWidth}x${screenHeight} ${coarse}`)
  }
})

test("BOOK-FOLD-14: only the Duo itself gets the fold among the review's windows", () => {
  const duo = fakeWindow({ width: 951, height: 669, screenWidth: 669, screenHeight: 951 })
  assert.equal(isSyntheticBookFold(duo), true)
  // The same window and screen without the iPhone signal, or without touch, is not the Duo.
  assert.equal(
    isSyntheticBookFold(
      fakeWindow({
        width: 951,
        height: 669,
        screenWidth: 669,
        screenHeight: 951,
        userAgent: IPAD_UA,
        platform: "MacIntel",
      }),
    ),
    false,
  )
  assert.equal(
    isSyntheticBookFold(
      fakeWindow({
        width: 951,
        height: 669,
        screenWidth: 669,
        screenHeight: 951,
        coarse: false,
        maxTouchPoints: 0,
      }),
    ),
    false,
  )
})

/*
 * BOOK-FOLD-15: what the iPhone Duo reports on iOS 27.3, measured in the app on 2026-12-26: the
 * Viewport Segments API exists and gives one segment while the phone lies flat, and `screen` keeps
 * the size of the cover screen (466x678) after the phone is opened.
 */
const onIos27 = (size) =>
  fakeWindow({
    screenWidth: 466,
    screenHeight: 678,
    viewport: { segments: [{ x: 0, y: 0, ...size }] },
    ...size,
  })

test("BOOK-FOLD-15: the open Duo gets the fold where WebKit reports one segment", () => {
  const open = onIos27({ width: 951, height: 669 })
  assert.equal(hasViewportSegmentsApi(open), true)
  assert.deepEqual(readWindowSegments(open), {
    segments: syntheticFoldSegments({ width: 951, height: 669 }),
    synthetic: true,
  })
  // The screen of the open phone, where iOS gives that one.
  assert.equal(
    isSyntheticBookFold(Object.assign(open, { screen: { width: 669, height: 951 } })),
    true,
  )
  // Upright, closed (either way up) and in Split View there is no page on each side.
  for (const [width, height] of [
    [669, 951],
    [466, 678],
    [678, 466],
    [475, 669],
  ]) {
    assert.equal(readWindowSegments(onIos27({ width, height })), null, `${width}x${height}`)
  }
})

test("BOOK-FOLD-16: a half-open Duo keeps the real fold, from the browser or from the app", () => {
  const segments = [
    { x: 0, y: 0, width: 465, height: 669 },
    { x: 486, y: 0, width: 465, height: 669 },
  ]
  const halfOpen = fakeWindow({
    width: 951,
    height: 669,
    screenWidth: 466,
    screenHeight: 678,
    viewport: { segments },
  })
  assert.deepEqual(readWindowSegments(halfOpen), { segments, synthetic: false })

  // The app knows the posture while the page still reports one segment.
  const inApp = onIos27({ width: 951, height: 669 })
  const bounds = { left: 465, right: 486, top: 0, bottom: 669 }
  setNativeFold({ posture: "half-opened", axis: "vertical", bounds })
  assert.deepEqual(readWindowSegments(inApp), { segments, synthetic: false })
  setNativeFold({ posture: "flat", axis: "vertical", bounds })
  assert.equal(readWindowSegments(inApp).synthetic, true)
})

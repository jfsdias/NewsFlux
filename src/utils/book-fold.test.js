import assert from "node:assert/strict"
import test from "node:test"

const { detectVerticalFold } = await import(new URL("desk-posture.js", import.meta.url))
const {
  hasTouchscreen,
  hasViewportSegmentsApi,
  isBookFoldWindow,
  isSyntheticBookFold,
  readWindowSegments,
  syntheticFoldSegments,
} = await import(new URL("book-fold.js", import.meta.url))

// The iPhone Duo open flat in landscape, the app full screen (the owner's capture: 951x669 CSS px).
// WebKit has no Viewport Segments API.
const DUO_FULL = {
  segmentsApi: false,
  touch: true,
  width: 951,
  height: 669,
  screenWidth: 951,
  screenHeight: 669,
}

const fakeWindow = ({
  width,
  height,
  screenWidth,
  screenHeight,
  coarse = true,
  maxTouchPoints = coarse ? 5 : 0,
  viewport,
}) => ({
  innerWidth: width,
  innerHeight: height,
  screen: { width: screenWidth, height: screenHeight },
  navigator: { maxTouchPoints },
  matchMedia: (query) => ({ matches: query === "(any-pointer: coarse)" && coarse }),
  ...(viewport === undefined ? {} : { viewport }),
})

test("BOOK-FOLD-1: the open iPhone Duo, full screen in landscape, gets the fold", () => {
  assert.equal(isBookFoldWindow(DUO_FULL), true)
  // iOS reports the screen in portrait whatever the rotation.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, screenWidth: 669, screenHeight: 951 }), true)
  // In a Safari tab the toolbars take some height; the window still spans the screen's width.
  assert.equal(isBookFoldWindow({ ...DUO_FULL, height: 600 }), true)
  // The limits of the size band are inclusive.
  for (const [long, short] of [
    [880, 600],
    [1100, 760],
  ]) {
    assert.equal(
      isBookFoldWindow({
        ...DUO_FULL,
        width: long,
        height: short,
        screenWidth: short,
        screenHeight: long,
      }),
      true,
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
  assert.equal(isBookFoldWindow({ ...DUO_FULL, segmentsApi: true }), false)

  const chromium = fakeWindow({
    width: 951,
    height: 669,
    screenWidth: 951,
    screenHeight: 669,
    viewport: { segments: [{ x: 0, y: 0, width: 951, height: 669 }] },
  })
  assert.equal(hasViewportSegmentsApi(chromium), true)
  assert.equal(isSyntheticBookFold(chromium), false)
  // One segment is no fold.
  assert.equal(readWindowSegments(chromium), null)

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

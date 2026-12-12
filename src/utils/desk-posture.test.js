import assert from "node:assert/strict"
import test from "node:test"

const {
  canOfferDeskToggle,
  DESK_CONTROLS_POSITIONS,
  DESK_MIN_WIDTH,
  detectHorizontalFold,
  detectVerticalFold,
  isDeskSwapped,
  readViewportSegments,
  resolveDeskMode,
} = await import(new URL("desk-posture.js", import.meta.url))

// Surface Duo, inner screens, laptop posture: two 951×326/327 segments around a 16px hinge.
const DUO_LAPTOP = [
  { x: 0, y: 0, width: 951, height: 326 },
  { x: 0, y: 342, width: 951, height: 327 },
]

test("DESK-POSTURE-1: two stacked segments are a horizontal fold with its hinge band", () => {
  assert.deepEqual(detectHorizontalFold(DUO_LAPTOP), {
    topHeight: 326,
    hingeTop: 326,
    hingeHeight: 16,
    bottomTop: 342,
    bottomHeight: 327,
  })
  // Order of the segments does not matter.
  assert.deepEqual(detectHorizontalFold([DUO_LAPTOP[1], DUO_LAPTOP[0]]), {
    topHeight: 326,
    hingeTop: 326,
    hingeHeight: 16,
    bottomTop: 342,
    bottomHeight: 327,
  })
  // A seamless fold (no mask) is still a fold, with a zero hinge.
  assert.equal(
    detectHorizontalFold([
      { x: 0, y: 0, width: 800, height: 400 },
      { x: 0, y: 400, width: 800, height: 400 },
    ]).hingeHeight,
    0,
  )
})

test("DESK-POSTURE-2: one segment, side-by-side segments or junk are not a horizontal fold", () => {
  assert.equal(detectHorizontalFold(null), null)
  assert.equal(detectHorizontalFold([]), null)
  assert.equal(detectHorizontalFold([{ x: 0, y: 0, width: 951, height: 669 }]), null)
  // Book posture: the hinge is vertical (segments side by side).
  assert.equal(
    detectHorizontalFold([
      { x: 0, y: 0, width: 540, height: 720 },
      { x: 568, y: 0, width: 540, height: 720 },
    ]),
    null,
  )
  // Three segments, overlapping segments, or segments of different widths.
  assert.equal(
    detectHorizontalFold([...DUO_LAPTOP, { x: 0, y: 700, width: 951, height: 10 }]),
    null,
  )
  assert.equal(
    detectHorizontalFold([
      { x: 0, y: 0, width: 951, height: 400 },
      { x: 0, y: 300, width: 951, height: 369 },
    ]),
    null,
  )
  assert.equal(
    detectHorizontalFold([
      { x: 0, y: 0, width: 951, height: 326 },
      { x: 0, y: 342, width: 600, height: 327 },
    ]),
    null,
  )
})

test("DESK-POSTURE-3: segments are read from window.viewport (Viewport Segments API) when present", () => {
  assert.deepEqual(readViewportSegments({ viewport: { segments: DUO_LAPTOP } }), DUO_LAPTOP)
  // DOMRect-like objects are copied to plain numbers.
  const rect = { x: 0, y: 342, width: 951, height: 327, extra: "ignored" }
  assert.deepEqual(readViewportSegments({ viewport: { segments: [rect] } }), [
    { x: 0, y: 342, width: 951, height: 327 },
  ])
  assert.equal(readViewportSegments({}), null)
  assert.equal(readViewportSegments({ viewport: {} }), null)
  assert.equal(readViewportSegments({ viewport: { segments: null } }), null)
  assert.equal(readViewportSegments(null), null)
})

test("DESK-POSTURE-4: desk mode is the fold when there is one, else the toggle in landscape ≥ 600", () => {
  assert.equal(DESK_MIN_WIDTH, 600)
  const fold = detectHorizontalFold(DUO_LAPTOP)
  // A real fold lays out on its segments whatever the toggle says.
  assert.equal(resolveDeskMode({ fold, preferred: false, width: 951, height: 669 }), "fold")
  assert.equal(resolveDeskMode({ fold, preferred: true, width: 951, height: 669 }), "fold")
  // The toggle: both Duo screens in landscape.
  assert.equal(resolveDeskMode({ fold: null, preferred: true, width: 951, height: 669 }), "toggle")
  assert.equal(resolveDeskMode({ fold: null, preferred: true, width: 678, height: 466 }), "toggle")
  assert.equal(resolveDeskMode({ fold: null, preferred: false, width: 951, height: 669 }), null)
  // Portrait, square or too narrow: no desk, even when preferred (rotating exits it).
  assert.equal(resolveDeskMode({ fold: null, preferred: true, width: 669, height: 951 }), null)
  assert.equal(resolveDeskMode({ fold: null, preferred: true, width: 700, height: 700 }), null)
  assert.equal(resolveDeskMode({ fold: null, preferred: true, width: 599, height: 400 }), null)
})

test("DESK-POSTURE-5: the toggle is offered only where it can apply and no fold decides", () => {
  const fold = detectHorizontalFold(DUO_LAPTOP)
  assert.equal(canOfferDeskToggle({ fold: null, width: 951, height: 669 }), true)
  assert.equal(canOfferDeskToggle({ fold: null, width: 678, height: 466 }), true)
  assert.equal(canOfferDeskToggle({ fold: null, width: 600, height: 400 }), true)
  assert.equal(canOfferDeskToggle({ fold: null, width: 669, height: 951 }), false)
  assert.equal(canOfferDeskToggle({ fold: null, width: 466, height: 678 }), false)
  assert.equal(canOfferDeskToggle({ fold: null, width: 599, height: 400 }), false)
  assert.equal(canOfferDeskToggle({ fold, width: 951, height: 669 }), false)
})

// The open book: two 467×669 segments side by side around a 16px hinge.
const DUO_BOOK = [
  { x: 0, y: 0, width: 467, height: 669 },
  { x: 483, y: 0, width: 468, height: 669 },
]

test("DESK-POSTURE-6: side-by-side segments are a spread, never a desk", () => {
  assert.deepEqual(detectVerticalFold(DUO_BOOK), {
    leftWidth: 467,
    hingeLeft: 467,
    hingeWidth: 16,
    rightLeft: 483,
    rightWidth: 468,
  })
  assert.deepEqual(detectVerticalFold([DUO_BOOK[1], DUO_BOOK[0]]).hingeWidth, 16)
  // Stacked segments (laptop posture), one segment or junk are not a spread.
  assert.equal(detectVerticalFold(DUO_LAPTOP), null)
  assert.equal(detectVerticalFold([DUO_BOOK[0]]), null)
  assert.equal(detectVerticalFold(null), null)
  const spread = detectVerticalFold(DUO_BOOK)
  // A spread is not a desk, even with desk mode remembered.
  assert.equal(
    resolveDeskMode({ fold: null, spread, preferred: true, width: 951, height: 669 }),
    null,
  )
  assert.equal(canOfferDeskToggle({ fold: null, spread, width: 951, height: 669 }), false)
})

test("the deck goes on the top half only when the setting says so", () => {
  assert.deepEqual(DESK_CONTROLS_POSITIONS, ["bottom", "top"])
  assert.equal(isDeskSwapped("top"), true)
  assert.equal(isDeskSwapped("bottom"), false)
  assert.equal(isDeskSwapped(), false)
  assert.equal(isDeskSwapped("left"), false)
})

import assert from "node:assert/strict"
import test from "node:test"

const {
  clampFloatingPosition,
  createFloatingPositionBounds,
  denormalizeFloatingPosition,
  hasClearFloatingPosition,
  migrateFloatingPositionPreference,
  normalizeFloatingPosition,
  parseFloatingPositionPreference,
  readFloatingPositionPreference,
  readVisibleViewport,
  resolveFloatingPosition,
  serializeFloatingPosition,
} = await import(new URL("floating-mark-all-position.js", import.meta.url))

test("floating Mark All bounds preserve safe areas and compact navigation clearance", () => {
  const bounds = createFloatingPositionBounds({
    viewportWidth: 390,
    viewportHeight: 844,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { top: 12, right: 10, bottom: 24, left: 8 },
    bottomReserved: 56,
  })

  assert.deepEqual(bounds, { maxX: 320, maxY: 704, minX: 20, minY: 24, topY: 24 })
})

test("on phones the floating Mark All rests only in a band above the tab bar, never mid-list", () => {
  const bounds = createFloatingPositionBounds({
    viewportWidth: 390,
    viewportHeight: 844,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { top: 47, right: 0, bottom: 68, left: 0 },
    maxLift: 96,
  })

  assert.deepEqual(bounds, { maxX: 330, maxY: 716, minX: 12, minY: 620, topY: 59 })
  // The owner's report: a pill dragged to the middle of a story now settles at the band's top.
  assert.deepEqual(clampFloatingPosition({ x: 330, y: 360 }, bounds), { x: 330, y: 620 })
  // A stored mid-screen preference maps into the band too.
  assert.equal(denormalizeFloatingPosition({ x: 1, y: 0 }, bounds).y, 620)
  // Sideways reach is untouched.
  assert.equal(clampFloatingPosition({ x: 0, y: 700 }, bounds).x, 12)
})

test("floating Mark All clamps both axes after a drag or viewport resize", () => {
  const bounds = createFloatingPositionBounds({
    viewportWidth: 390,
    viewportHeight: 500,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
    bottomReserved: 56,
  })

  assert.deepEqual(clampFloatingPosition({ x: 4000, y: 4000 }, bounds), {
    x: bounds.maxX,
    y: bounds.maxY,
  })
  assert.deepEqual(clampFloatingPosition({ x: -100, y: -100 }, bounds), {
    x: bounds.minX,
    y: bounds.minY,
  })
})

test("normalized floating Mark All positions survive viewport changes without escaping bounds", () => {
  const originalBounds = createFloatingPositionBounds({
    viewportWidth: 884,
    viewportHeight: 1107,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
    bottomReserved: 0,
  })
  const position = { x: originalBounds.maxX, y: originalBounds.minY }
  const normalized = normalizeFloatingPosition(position, originalBounds)
  const resizedBounds = createFloatingPositionBounds({
    viewportWidth: 466,
    viewportHeight: 500,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
    bottomReserved: 56,
  })

  assert.deepEqual(normalized, { x: 1, y: 0 })
  assert.deepEqual(denormalizeFloatingPosition(normalized, resizedBounds), {
    x: resizedBounds.maxX,
    y: resizedBounds.minY,
  })
})

test("normalized position conversion handles a viewport with no available travel", () => {
  const bounds = { maxX: 12, maxY: 12, minX: 12, minY: 12 }

  assert.deepEqual(normalizeFloatingPosition({ x: 40, y: -1 }, bounds), { x: 0, y: 0 })
  assert.deepEqual(denormalizeFloatingPosition({ x: 1, y: 1 }, bounds), { x: 12, y: 12 })
})

test("stored position preferences reject malformed or outdated values", () => {
  assert.equal(parseFloatingPositionPreference("not-json"), null)
  assert.equal(parseFloatingPositionPreference('{"version":2,"x":0.5,"y":0.5}'), null)
  assert.equal(parseFloatingPositionPreference('{"version":1,"x":"0.5","y":0.5}'), null)
  assert.deepEqual(parseFloatingPositionPreference('{"version":1,"x":2,"y":-1}'), {
    x: 1,
    y: 0,
  })
})

// A 390 × 844 phone: upright it is COMPACT (band of 96px above the tab bar), turned on its side it
// is MEDIUM (no band, no tab bar).
const portraitBounds = () =>
  createFloatingPositionBounds({
    viewportWidth: 390,
    viewportHeight: 844,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { top: 47, right: 0, bottom: 68, left: 0 },
    maxLift: 96,
  })
const landscapeBounds = () =>
  createFloatingPositionBounds({
    viewportWidth: 844,
    viewportHeight: 390,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { top: 0, right: 47, bottom: 21, left: 47 },
  })

test("v2 stores how far above its docked row the control rests, not a fraction of the band", () => {
  const bounds = portraitBounds()
  const preference = serializeFloatingPosition({ x: 12, y: 666 }, bounds)

  assert.deepEqual(preference, { version: 2, x: 0, lift: 50 })
  assert.deepEqual(readFloatingPositionPreference(JSON.stringify(preference)), preference)
  assert.deepEqual(resolveFloatingPosition(preference, bounds), { x: 12, y: 666 })
  // Docked row (lift 0) and band top (lift 96) map to the band's ends.
  assert.equal(resolveFloatingPosition({ version: 2, x: 1, lift: 0 }, bounds).y, bounds.maxY)
  assert.equal(resolveFloatingPosition({ version: 2, x: 1, lift: 96 }, bounds).y, bounds.minY)
})

test("v2 rejects malformed values and never stores a negative lift", () => {
  assert.equal(readFloatingPositionPreference("not-json"), null)
  assert.equal(readFloatingPositionPreference('{"version":2,"x":0.5,"y":0.5}'), null)
  assert.equal(readFloatingPositionPreference('{"version":2,"x":0.5,"lift":"9"}'), null)
  assert.equal(readFloatingPositionPreference('{"version":3,"x":0.5,"lift":9}'), null)
  assert.deepEqual(readFloatingPositionPreference('{"version":2,"x":2,"lift":-4}'), {
    version: 2,
    x: 1,
    lift: 0,
  })
  const bounds = portraitBounds()
  assert.equal(serializeFloatingPosition({ x: 100, y: 4000 }, bounds).lift, 0)
})

test("a v1 position migrates to v2 at the same pixel, limited to the band", () => {
  const bounds = portraitBounds()
  // v1 y was a fraction of [topY, maxY] = [59, 716]. 0.95 → 59 + 0.95 × 657 = 683.15: already in
  // the band, so it must stay at that pixel rather than jump to 620 + 0.95 × 96 = 711.2.
  const insideBand = readFloatingPositionPreference('{"version":1,"x":1,"y":0.95}')
  assert.deepEqual(insideBand, { version: 1, x: 1, y: 0.95 })
  assert.equal(resolveFloatingPosition(insideBand, bounds).y, 59 + 0.95 * 657)
  assert.deepEqual(migrateFloatingPositionPreference(insideBand, bounds), {
    version: 2,
    x: 1,
    lift: Math.round(716 - (59 + 0.95 * 657)),
  })

  // A mid-screen v1 position (y 0.5 → 387.5px) is above the band: it settles at the band's top.
  const midScreen = readFloatingPositionPreference('{"version":1,"x":0,"y":0.5}')
  assert.deepEqual(resolveFloatingPosition(midScreen, bounds), { x: 12, y: bounds.minY })
  assert.deepEqual(migrateFloatingPositionPreference(midScreen, bounds), {
    version: 2,
    x: 0,
    lift: 96,
  })

  // v1 y = 0 was the top of the screen: on a phone the band's top, never below it.
  const top = readFloatingPositionPreference('{"version":1,"x":0,"y":0}')
  assert.equal(resolveFloatingPosition(top, bounds).y, bounds.minY)
})

test("a saved place survives portrait → landscape → portrait without jumping", () => {
  const portrait = portraitBounds()
  const landscape = landscapeBounds()

  // Saved upright 40px above the docked row, at the left thumb.
  const saved = serializeFloatingPosition({ x: portrait.minX, y: portrait.maxY - 40 }, portrait)
  assert.deepEqual(saved, { version: 2, x: 0, lift: 40 })

  // Turned on its side (MEDIUM, no band): still 40px above its lowest row, not at the top.
  const turned = resolveFloatingPosition(saved, landscape)
  assert.deepEqual(turned, { x: landscape.minX, y: landscape.maxY - 40 })
  assert.ok(turned.y > landscape.topY + 100)

  // Back upright: the very same pixel as before.
  assert.deepEqual(resolveFloatingPosition(saved, portrait), {
    x: portrait.minX,
    y: portrait.maxY - 40,
  })

  // The band's top (lift 96) upright is 96px up in landscape too, not the top of the screen.
  const bandTop = serializeFloatingPosition({ x: portrait.maxX, y: portrait.minY }, portrait)
  assert.equal(resolveFloatingPosition(bandTop, landscape).y, landscape.maxY - 96)
  assert.equal(resolveFloatingPosition(bandTop, portrait).y, portrait.minY)

  // A place saved high in landscape (lift 200) is limited to the band upright, then restored.
  const high = serializeFloatingPosition({ x: landscape.maxX, y: landscape.maxY - 200 }, landscape)
  assert.equal(resolveFloatingPosition(high, portrait).y, portrait.minY)
  assert.equal(resolveFloatingPosition(high, landscape).y, landscape.maxY - 200)
})

test("the bounds follow the visual viewport when the keyboard shrinks it", () => {
  const keyboardOpen = {
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: { width: 390, height: 508, offsetTop: 0, offsetLeft: 0 },
  }
  assert.deepEqual(readVisibleViewport(keyboardOpen), { width: 390, height: 508, top: 0, left: 0 })
  assert.deepEqual(readVisibleViewport({ innerWidth: 390, innerHeight: 844 }), {
    width: 390,
    height: 844,
    top: 0,
    left: 0,
  })

  const viewport = readVisibleViewport(keyboardOpen)
  const bounds = createFloatingPositionBounds({
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    viewportTop: viewport.top,
    viewportLeft: viewport.left,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { top: 47, right: 0, bottom: 68, left: 0 },
    maxLift: 96,
  })
  // The control's bottom edge stays above the keyboard's top (508px).
  assert.equal(bounds.maxY + 48 <= 508, true)
  assert.equal(resolveFloatingPosition({ version: 2, x: 1, lift: 0 }, bounds).y, bounds.maxY)

  // A visual viewport scrolled by the keyboard keeps the bounds inside what is visible.
  const scrolled = createFloatingPositionBounds({
    viewportWidth: 390,
    viewportHeight: 508,
    viewportTop: 120,
    controlWidth: 48,
    controlHeight: 48,
  })
  assert.equal(scrolled.topY, 132)
  assert.equal(scrolled.maxY, 120 + 508 - 12 - 48)
})

// The landscape phone (844x390, MEDIUM): the control rail is a 48px column at x 784-832, full height.
const landscapeWithRail = () =>
  createFloatingPositionBounds({
    viewportWidth: 844,
    viewportHeight: 390,
    controlWidth: 48,
    controlHeight: 48,
    safeArea: { left: 80 },
    obstacles: [{ left: 784, top: 0, right: 832, bottom: 390 }],
  })

const overlaps = (position, rect, size = 48) =>
  position.x < rect.right &&
  position.x + size > rect.left &&
  position.y < rect.bottom &&
  position.y + size > rect.top

test("a restored v1 or v2 place never rests on the control rail", () => {
  const bounds = landscapeWithRail()
  const rail = bounds.obstacles[0]

  const fromV1 = resolveFloatingPosition({ version: 1, x: 1, y: 0 }, bounds)
  assert.equal(overlaps(fromV1, rail), false)
  // Beside the rail with the 8px gap, at the same height.
  assert.deepEqual(fromV1, { x: 784 - 8 - 48, y: 12 })

  const fromV2 = resolveFloatingPosition({ version: 2, x: 1, lift: 68 }, bounds)
  assert.equal(overlaps(fromV2, rail), false)
  assert.deepEqual(fromV2, { x: 728, y: bounds.maxY - 68 })

  const migrated = migrateFloatingPositionPreference({ version: 1, x: 1, y: 0 }, bounds)
  assert.equal(migrated.version, 2)
  assert.deepEqual(resolveFloatingPosition(migrated, bounds), fromV1)
})

test("a drag onto a control stops beside it, at the nearest clear place", () => {
  const bounds = createFloatingPositionBounds({
    viewportWidth: 1280,
    viewportHeight: 800,
    controlWidth: 48,
    controlHeight: 48,
    obstacles: [{ left: 600, top: 740, right: 700, bottom: 788 }],
  })
  // Dropped over the right half of the footer control: it moves just past its right edge (48px),
  // a shorter move than going above it (56px).
  const dropped = clampFloatingPosition({ x: 660, y: 740 }, bounds)
  assert.deepEqual(dropped, { x: 700 + 8, y: 740 })
  assert.equal(overlaps(dropped, bounds.obstacles[0]), false)
  // A place already clear is left alone.
  assert.deepEqual(clampFloatingPosition({ x: 100, y: 100 }, bounds), { x: 100, y: 100 })
})

test("bounds without obstacles keep their shape; full obstacles leave no clear place", () => {
  const plain = createFloatingPositionBounds({
    viewportWidth: 390,
    viewportHeight: 844,
    controlWidth: 48,
    controlHeight: 48,
    obstacles: [],
  })
  assert.equal("obstacles" in plain, false)
  assert.equal(hasClearFloatingPosition(plain), true)
  assert.equal(hasClearFloatingPosition(landscapeWithRail()), true)

  const covered = createFloatingPositionBounds({
    viewportWidth: 200,
    viewportHeight: 200,
    controlWidth: 48,
    controlHeight: 48,
    obstacles: [{ left: 0, top: 0, right: 200, bottom: 200 }],
  })
  assert.equal(hasClearFloatingPosition(covered), false)
})

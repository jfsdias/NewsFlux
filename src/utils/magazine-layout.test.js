import assert from "node:assert/strict"
import test from "node:test"

const { columnsFor, computePageLayout, fitPage, PAGE_GAP, PAGE_LAYOUTS } = await import(
  new URL("magazine-layout.js", import.meta.url)
)

// The page areas measured in the app (between the header and the page footer) on each posture.
const AREAS = {
  inner: { width: 823, height: 456 }, // 951×669, rail beside
  outer: { width: 566, height: 335 }, // 678×466, rail beside, compact header
  portrait: { width: 434, height: 411, posture: { portrait: true } }, // 466×678, tab bar below
  innerPortrait: { width: 541, height: 748, posture: { portrait: true } }, // 669×951
  // The open book, 951×669 with a 16px vertical hinge: two 427-wide pages.
  spread: { width: 427 * 2 + 16, height: 487, posture: { spread: { hingeWidth: 16 } } },
  deskInner: { width: 903, height: 219, posture: { desk: true } }, // the top half at 951×669
  deskOuter: { width: 646, height: 150, posture: { desk: true } }, // the top half at 678×466
}

// Nothing may overflow: the lead keeps its minimum and the secondaries fit across or down.
const assertFits = (area, layout) => {
  const { pageHeight, pageWidth, rowHeight, secondaries } = layout
  if (layout.kind === "wide" || layout.kind === "short") {
    const spec = PAGE_LAYOUTS[layout.kind]
    assert.ok(pageHeight - PAGE_GAP - rowHeight >= spec.leadMin, "the lead keeps its height")
    assert.ok(secondaries * (spec.cardMinWidth + PAGE_GAP) - PAGE_GAP <= pageWidth, "cards fit")
  } else if (layout.kind === "portrait") {
    const spec = PAGE_LAYOUTS.portrait
    const rows = secondaries * rowHeight + Math.max(0, secondaries - 1) * spec.rowGap
    const lead = spec.leadMin + (pageHeight >= spec.excerptFrom ? spec.excerptHeight : 0)
    assert.ok(lead + PAGE_GAP + rows <= pageHeight, "the rows fit under the lead")
  } else {
    const spec = PAGE_LAYOUTS.band
    const lead = Math.max(spec.leadMinWidth, pageWidth * spec.leadShare)
    assert.ok(lead + secondaries * (spec.cardMinWidth + PAGE_GAP) <= pageWidth, "the band fits")
  }
}

test("MAG-LAYOUT-1: the inner screen (951×669) is a wide page: a lead and four secondaries", () => {
  const layout = computePageLayout(AREAS.inner)
  assert.equal(layout.kind, "wide")
  assert.equal(layout.secondaries, 4)
  assert.equal(layout.slots, 5)
  assert.equal(layout.pagesPerView, 1)
  assert.equal(layout.rowHeight, PAGE_LAYOUTS.wide.rowHeight)
  assertFits(AREAS.inner, layout)
})

test("MAG-LAYOUT-2: the outer screen (678×466) is a short page: a lead and three secondaries", () => {
  const layout = computePageLayout(AREAS.outer)
  assert.equal(layout.kind, "short")
  assert.equal(layout.secondaries, 3)
  assert.equal(layout.slots, 4)
  assertFits(AREAS.outer, layout)
})

test("MAG-LAYOUT-3: portrait (466×678) is a lead over three compact rows; taller fits more", () => {
  const layout = computePageLayout(AREAS.portrait)
  assert.equal(layout.kind, "portrait")
  assert.equal(layout.secondaries, 3)
  assert.equal(layout.slots, 4)
  assertFits(AREAS.portrait, layout)

  const tall = computePageLayout(AREAS.innerPortrait)
  assert.equal(tall.kind, "portrait")
  assert.equal(tall.secondaries, PAGE_LAYOUTS.portrait.max)
  assertFits(AREAS.innerPortrait, tall)

  // The phones held upright, below their clock: the lead keeps two lines of its excerpt.
  for (const area of [
    { width: 388, height: 567, posture: { portrait: true } }, // 420×912
    { width: 576, height: 672, posture: { portrait: true } }, // 704×933
  ]) {
    const phone = computePageLayout(area)
    assert.equal(phone.secondaries, area.width < 500 ? 4 : 5)
    assertFits(area, phone)
  }

  // A portrait window too short for one row keeps just the lead rather than overflow.
  const cramped = computePageLayout({ width: 400, height: 200, posture: { portrait: true } })
  assert.equal(cramped.secondaries, 0)
  assert.equal(cramped.slots, 1)
})

test("MAG-LAYOUT-4: the open book shows a spread: two portrait pages, nothing under the hinge", () => {
  const layout = computePageLayout(AREAS.spread)
  assert.equal(layout.pagesPerView, 2)
  assert.equal(layout.pageWidth, 427)
  assert.equal(layout.kind, "portrait")
  assert.equal(layout.secondaries, 4)
  assert.equal(layout.slots, 5)
  assertFits(AREAS.spread, layout)
})

test("MAG-LAYOUT-5: desk mode's top half is one band: the lead and the secondaries in a row", () => {
  const inner = computePageLayout(AREAS.deskInner)
  assert.equal(inner.kind, "band")
  assert.equal(inner.secondaries, 3)
  assert.equal(inner.slots, 4)
  assertFits(AREAS.deskInner, inner)

  const outer = computePageLayout(AREAS.deskOuter)
  assert.equal(outer.kind, "band")
  assert.equal(outer.secondaries, 2)
  assertFits(AREAS.deskOuter, outer)
})

test("MAG-LAYOUT-6: one pixel less than a composition needs falls back to a smaller one", () => {
  const { short, wide } = PAGE_LAYOUTS
  const wideHeight = wide.leadMin + PAGE_GAP + wide.rowHeight
  assert.equal(computePageLayout({ width: 823, height: wideHeight }).kind, "wide")
  assert.equal(computePageLayout({ width: 823, height: wideHeight - 1 }).kind, "short")
  const shortHeight = short.leadMin + PAGE_GAP + short.rowHeight
  assert.equal(computePageLayout({ width: 823, height: shortHeight - 1 }).kind, "band")
  // Columns: one more card only when it fits whole.
  const fourCards = 4 * (wide.cardMinWidth + PAGE_GAP) - PAGE_GAP
  assert.equal(computePageLayout({ width: fourCards, height: 456 }).secondaries, 4)
  assert.equal(computePageLayout({ width: fourCards - 1, height: 456 }).secondaries, 3)
  // Before the first measurement (0×0) the layout is still a valid one-lead page.
  const unmeasured = computePageLayout({ width: 0, height: 0 })
  assert.ok(unmeasured.slots >= 1)
})

test("MAG-LAYOUT-FIT-1: what a page holds follows its composition", () => {
  const { rowGap } = PAGE_LAYOUTS.portrait
  const lead = { lead: 200, tightLead: 200 }
  // The least height each composition needs: exactly that fits, a pixel less does not.
  for (const [kind, secondaries, least] of [
    ["portrait", [70, 90], 200 + PAGE_GAP + 70 + rowGap + 90],
    ["wide", [70, 90], 200 + PAGE_GAP + 90],
    ["short", [120], 200 + PAGE_GAP + 120],
    ["band", [120, 180], 200],
    ["band", [120, 280], 280],
    ["portrait", [], 200],
  ]) {
    assert.equal(fitPage({ kind, pageHeight: least }, lead, secondaries), "full", kind)
    assert.equal(fitPage({ kind, pageHeight: least - 1 }, lead, secondaries), null, kind)
  }
})

test("MAG-LAYOUT-FIT-2: across the page the lead's excerpt gives way before a story; portrait keeps it", () => {
  const lead = { lead: 260, tightLead: 200 }
  const pageHeight = 200 + PAGE_GAP + 90
  assert.equal(fitPage({ kind: "wide", pageHeight }, lead, [70, 90]), "tight")
  assert.equal(fitPage({ kind: "wide", pageHeight: pageHeight + 60 }, lead, [70, 90]), "full")
  assert.equal(fitPage({ kind: "portrait", pageHeight }, lead, [90]), null)
})

test("MAG-LAYOUT-FIT-3: the cards share the row between them, however many they are", () => {
  assert.deepEqual(
    [0, 1, 2, 4].map((count) => columnsFor("wide", count)),
    [1, 1, 2, 4],
  )
  assert.equal(columnsFor("portrait", 4), 1)
})

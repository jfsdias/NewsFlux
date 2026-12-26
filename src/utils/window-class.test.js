import assert from "node:assert/strict"
import test from "node:test"

const windowClassModule = await import(new URL("window-class.js", import.meta.url))
const {
  classifyWindowClass,
  isCompactClass,
  isDesktopClass,
  isKeyboardResize,
  isMediumClass,
  isSplitViewWidth,
  WINDOW_CLASSES,
} = windowClassModule

test("WINDOW-CLASS: frozen constants integrity", () => {
  assert.equal(WINDOW_CLASSES.COMPACT, "COMPACT")
  assert.equal(WINDOW_CLASSES.MEDIUM, "MEDIUM")
  assert.equal(WINDOW_CLASSES.DESKTOP, "DESKTOP")
  assert.throws(() => {
    WINDOW_CLASSES.EXPANDED = "EXPANDED"
  })
})

test("WINDOW-CLASS: required boundary gates", () => {
  // 599x480 => COMPACT (width < 600 && height >= 480)
  assert.equal(classifyWindowClass(599, 480), WINDOW_CLASSES.COMPACT)
  assert.equal(classifyWindowClass({ width: 599, height: 480 }), WINDOW_CLASSES.COMPACT)

  // 599x479 => MEDIUM (width < 600 && height < 480)
  assert.equal(classifyWindowClass(599, 479), WINDOW_CLASSES.MEDIUM)
  assert.equal(classifyWindowClass({ width: 599, height: 479 }), WINDOW_CLASSES.MEDIUM)

  // 600x480 => MEDIUM (600 <= width < 993)
  assert.equal(classifyWindowClass(600, 480), WINDOW_CLASSES.MEDIUM)
  assert.equal(classifyWindowClass({ width: 600, height: 480 }), WINDOW_CLASSES.MEDIUM)

  // 992x1104 => MEDIUM (600 <= width < 993)
  assert.equal(classifyWindowClass(992, 1104), WINDOW_CLASSES.MEDIUM)
  assert.equal(classifyWindowClass({ width: 992, height: 1104 }), WINDOW_CLASSES.MEDIUM)

  // 993x1104 => DESKTOP (width >= 993)
  assert.equal(classifyWindowClass(993, 1104), WINDOW_CLASSES.DESKTOP)
  assert.equal(classifyWindowClass({ width: 993, height: 1104 }), WINDOW_CLASSES.DESKTOP)

  // 884x1104 => MEDIUM (Fold unfolded portrait)
  assert.equal(classifyWindowClass(884, 1104), WINDOW_CLASSES.MEDIUM)
  assert.equal(classifyWindowClass({ width: 884, height: 1104 }), WINDOW_CLASSES.MEDIUM)
})

test("WINDOW-CLASS: common device profiles matrix", () => {
  // 390x844 => COMPACT (standard mobile portrait)
  assert.equal(classifyWindowClass(390, 844), WINDOW_CLASSES.COMPACT)
  assert.ok(isCompactClass(classifyWindowClass(390, 844)))

  // 390x400 => MEDIUM (short height mobile landscape)
  assert.equal(classifyWindowClass(390, 400), WINDOW_CLASSES.MEDIUM)
  assert.ok(isMediumClass(classifyWindowClass(390, 400)))

  // 768x1024 => MEDIUM (tablet portrait)
  assert.equal(classifyWindowClass(768, 1024), WINDOW_CLASSES.MEDIUM)
  assert.ok(isMediumClass(classifyWindowClass(768, 1024)))

  // 900x900 => MEDIUM (square fold / small desktop window)
  assert.equal(classifyWindowClass(900, 900), WINDOW_CLASSES.MEDIUM)
  assert.ok(isMediumClass(classifyWindowClass(900, 900)))

  // 1280x800 => DESKTOP (laptop / monitor)
  assert.equal(classifyWindowClass(1280, 800), WINDOW_CLASSES.DESKTOP)
  assert.ok(isDesktopClass(classifyWindowClass(1280, 800)))
})

const split = (width, height, sidebarCollapsed = false) =>
  isSplitViewWidth({ width, windowClass: classifyWindowClass(width, height), sidebarCollapsed })

test("WINDOW-CLASS: split view needs 1100px of content beside the navigation", () => {
  // Medium rail (80px): MEDIUM is under 993px, so it never splits. The open Duo (951x669) and the
  // open Fold (884x1104) open the reader full size.
  assert.equal(split(951, 669), false)
  assert.equal(split(992, 700), false)
  assert.equal(split(884, 1104), false)

  // Expanded desktop sidebar (240px): from 1340px. Collapsed: the content is the whole window,
  // so from 1100px.
  assert.equal(split(1024, 768), false)
  assert.equal(split(1114, 768), false)
  assert.equal(split(1280, 800), false)
  assert.equal(split(1339, 768), false)
  assert.equal(split(1340, 768), true)
  assert.equal(split(1440, 900), true)
  assert.equal(split(993, 768, true), false)
  assert.equal(split(1099, 768, true), false)
  assert.equal(split(1100, 768, true), true)
  assert.equal(split(1280, 800, true), true)

  // Phones never split.
  assert.equal(split(390, 844), false)
})

test("WINDOW-CLASS: an open book splits a MEDIUM window at the fold", () => {
  const bookFold = { leftWidth: 475.5, hingeLeft: 475.5, hingeWidth: 0, rightLeft: 475.5 }
  // The iPhone Duo open flat in landscape (synthetic fold): rail and list | reader.
  assert.equal(isSplitViewWidth({ width: 951, windowClass: WINDOW_CLASSES.MEDIUM, bookFold }), true)
  // The same window without a fold keeps the reader full size (#410).
  assert.equal(isSplitViewWidth({ width: 951, windowClass: WINDOW_CLASSES.MEDIUM }), false)
  assert.equal(
    isSplitViewWidth({ width: 951, windowClass: WINDOW_CLASSES.MEDIUM, bookFold: null }),
    false,
  )
  // A fold does not change the other classes: a COMPACT window never splits, and DESKTOP keeps the
  // 1100px rule (its sidebar does not fit a page).
  assert.equal(
    isSplitViewWidth({ width: 560, windowClass: WINDOW_CLASSES.COMPACT, bookFold }),
    false,
  )
  assert.equal(
    isSplitViewWidth({ width: 1114, windowClass: WINDOW_CLASSES.DESKTOP, bookFold }),
    false,
  )
  assert.equal(
    isSplitViewWidth({ width: 1440, windowClass: WINDOW_CLASSES.DESKTOP, bookFold }),
    true,
  )
})

test("touch UI applies to a coarse pointer at any width and to COMPACT/MEDIUM windows", async () => {
  const { isTouchUi } = await import(new URL("window-class.js", import.meta.url))
  assert.equal(isTouchUi({ hasCoarsePointer: false, windowClass: "COMPACT" }), true)
  assert.equal(isTouchUi({ hasCoarsePointer: false, windowClass: "MEDIUM" }), true)
  assert.equal(isTouchUi({ hasCoarsePointer: true, windowClass: "DESKTOP" }), true)
  assert.equal(isTouchUi({ hasCoarsePointer: false, windowClass: "DESKTOP" }), false)
})

test("WINDOW-CLASS: the on-screen keyboard is not another window", () => {
  const closedFold = { width: 475, height: 751 }
  const overKeyboard = { width: 475, height: 418 }
  assert.equal(isKeyboardResize(closedFold, overKeyboard, true), true)
  // During a multi-step open or close the baseline stays at the full height.
  assert.equal(isKeyboardResize(closedFold, { width: 475, height: 620 }, true), true)
  assert.equal(isKeyboardResize(closedFold, closedFold, true), false)
  assert.equal(isKeyboardResize(closedFold, { width: 933, height: 704 }, true), false)
  // No field has the focus: a split screen, for one.
  assert.equal(isKeyboardResize(closedFold, overKeyboard, false), false)
  // The keyboard goes away, and a phone is turned with a field focused.
  assert.equal(isKeyboardResize(overKeyboard, closedFold, true), false)
  assert.equal(isKeyboardResize(closedFold, { width: 751, height: 475 }, true), false)
})

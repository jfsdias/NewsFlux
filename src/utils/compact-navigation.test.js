import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"

const compactNavModule = await import(new URL("compact-navigation.js", import.meta.url))
const {
  COMPACT_NAV_DESTINATIONS,
  COMPACT_NAV_DESTINATION_ORDER,
  COMPACT_NAV_MAX_DESTINATIONS,
  COMPACT_NAV_MIN_DESTINATIONS,
  DEFAULT_COMPACT_NAV_DESTINATIONS,
  resolveCompactNavActiveKey,
  resolveCompactNavHiddenDestinations,
  resolveCompactNavVisibleDestinations,
  sanitizeCompactNavDestinations,
  shouldRenderCompactNavigation,
  toggleCompactNavDestination,
} = compactNavModule

test("COMPACT-NAV: destination keys integrity", () => {
  assert.equal(COMPACT_NAV_DESTINATIONS.HOME, "home")
  assert.equal(COMPACT_NAV_DESTINATIONS.ALL, "all")
  assert.equal(COMPACT_NAV_DESTINATIONS.TODAY, "today")
  assert.equal(COMPACT_NAV_DESTINATIONS.STARRED, "starred")
  assert.equal(COMPACT_NAV_DESTINATIONS.HIGHLIGHTS, "highlights")
  assert.equal(COMPACT_NAV_DESTINATIONS.SOURCES, "sources")
})

test("COMPACT-NAV: active key resolution across routes", () => {
  // Home root and home article
  assert.equal(resolveCompactNavActiveKey("/"), COMPACT_NAV_DESTINATIONS.HOME)
  assert.equal(resolveCompactNavActiveKey("/entry/123"), COMPACT_NAV_DESTINATIONS.HOME)

  // All and All article
  assert.equal(resolveCompactNavActiveKey("/all"), COMPACT_NAV_DESTINATIONS.ALL)
  assert.equal(resolveCompactNavActiveKey("/all/entry/456"), COMPACT_NAV_DESTINATIONS.ALL)

  // Today and Today article
  assert.equal(resolveCompactNavActiveKey("/today"), COMPACT_NAV_DESTINATIONS.TODAY)
  assert.equal(resolveCompactNavActiveKey("/today/entry/789"), COMPACT_NAV_DESTINATIONS.TODAY)

  // Starred and Starred article
  assert.equal(resolveCompactNavActiveKey("/starred"), COMPACT_NAV_DESTINATIONS.STARRED)
  assert.equal(resolveCompactNavActiveKey("/starred/entry/101"), COMPACT_NAV_DESTINATIONS.STARRED)

  assert.equal(resolveCompactNavActiveKey("/highlights"), "highlights")
  assert.equal(resolveCompactNavActiveKey("/highlights?from=bar"), "highlights")

  // Feed and Feed article -> Sources
  assert.equal(resolveCompactNavActiveKey("/feed/42"), COMPACT_NAV_DESTINATIONS.SOURCES)
  assert.equal(resolveCompactNavActiveKey("/feed/42/entry/102"), COMPACT_NAV_DESTINATIONS.SOURCES)

  // Category and Category article -> Sources
  assert.equal(resolveCompactNavActiveKey("/category/7"), COMPACT_NAV_DESTINATIONS.SOURCES)
  assert.equal(
    resolveCompactNavActiveKey("/category/7/entry/103"),
    COMPACT_NAV_DESTINATIONS.SOURCES,
  )

  // History and other unmapped routes
  assert.equal(resolveCompactNavActiveKey("/history"), null)
  assert.equal(resolveCompactNavActiveKey("/settings"), null)
  assert.equal(resolveCompactNavActiveKey(""), null)
  assert.equal(resolveCompactNavActiveKey(null), null)
})

test("COMPACT-NAV: visibility condition rules", () => {
  // Only visible when COMPACT and NOT in reader
  assert.equal(
    shouldRenderCompactNavigation({ windowClass: "COMPACT", isReaderActive: false }),
    true,
  )

  // Suppressed during reader even in COMPACT (Option B)
  assert.equal(
    shouldRenderCompactNavigation({ windowClass: "COMPACT", isReaderActive: true }),
    false,
  )

  // Never visible in MEDIUM
  assert.equal(
    shouldRenderCompactNavigation({ windowClass: "MEDIUM", isReaderActive: false }),
    false,
  )
  assert.equal(
    shouldRenderCompactNavigation({ windowClass: "MEDIUM", isReaderActive: true }),
    false,
  )

  // Never visible in DESKTOP
  assert.equal(
    shouldRenderCompactNavigation({ windowClass: "DESKTOP", isReaderActive: false }),
    false,
  )
  assert.equal(
    shouldRenderCompactNavigation({ windowClass: "DESKTOP", isReaderActive: true }),
    false,
  )
})

test("COMPACT-NAV: destination keys contract and immutability", () => {
  assert.throws(() => {
    COMPACT_NAV_DESTINATIONS.EXTRA = "extra"
  })
  const expectedKeys = ["HOME", "ALL", "TODAY", "STARRED", "HIGHLIGHTS", "SOURCES"]
  assert.deepEqual(Object.keys(COMPACT_NAV_DESTINATIONS).toSorted(), expectedKeys.toSorted())
})

test("BAR-PICK: canonical order, limits and default are the frozen §6.1 contract", () => {
  assert.deepEqual(
    [...COMPACT_NAV_DESTINATION_ORDER],
    ["home", "all", "today", "starred", "highlights", "sources"],
  )
  assert.equal(COMPACT_NAV_MAX_DESTINATIONS, 4)
  assert.equal(COMPACT_NAV_MIN_DESTINATIONS, 2)
  assert.deepEqual([...DEFAULT_COMPACT_NAV_DESTINATIONS], ["home", "today", "starred", "sources"])
})

test("BAR-PICK: sanitize drops unknown keys and duplicates and keeps a valid pick order", () => {
  assert.deepEqual(sanitizeCompactNavDestinations(["sources", "bogus", "all", "all"]), [
    "sources",
    "all",
  ])
  assert.deepEqual(sanitizeCompactNavDestinations(["today", 42, null, "home", "starred"]), [
    "today",
    "home",
    "starred",
  ])
  assert.deepEqual(sanitizeCompactNavDestinations(["all", "today"]), ["all", "today"])
  assert.deepEqual(sanitizeCompactNavDestinations(["starred", "sources", "home", "all"]), [
    "starred",
    "sources",
    "home",
    "all",
  ])
})

test("BAR-PICK: sanitize falls back to the default outside the 2..4 window or off-array", () => {
  const fallback = [...DEFAULT_COMPACT_NAV_DESTINATIONS]
  assert.deepEqual(sanitizeCompactNavDestinations(["home"]), fallback)
  assert.deepEqual(sanitizeCompactNavDestinations([]), fallback)
  assert.deepEqual(
    sanitizeCompactNavDestinations(["home", "all", "today", "starred", "sources"]),
    fallback,
  )
  assert.deepEqual(sanitizeCompactNavDestinations("home,today"), fallback)
  assert.deepEqual(sanitizeCompactNavDestinations(null), fallback)
  assert.deepEqual(sanitizeCompactNavDestinations({ 0: "home" }), fallback)
  // The default itself is never returned by reference.
  assert.notEqual(sanitizeCompactNavDestinations(["home"]), DEFAULT_COMPACT_NAV_DESTINATIONS)
})

test("BAR-PICK: visible destinations render in canonical order regardless of pick order", () => {
  assert.deepEqual(resolveCompactNavVisibleDestinations(["sources", "all", "home"]), [
    "home",
    "all",
    "sources",
  ])
  assert.deepEqual(
    resolveCompactNavVisibleDestinations(["sources", "starred", "today", "all", "home"]),
    ["home", "all", "today", "starred"],
  )
  assert.deepEqual(resolveCompactNavVisibleDestinations(["sources", "highlights", "starred"]), [
    "starred",
    "highlights",
    "sources",
  ])
  assert.deepEqual(resolveCompactNavVisibleDestinations(["bogus"]), [])
  assert.deepEqual(resolveCompactNavVisibleDestinations(), [])
  assert.deepEqual(
    [...resolveCompactNavVisibleDestinations(DEFAULT_COMPACT_NAV_DESTINATIONS)],
    ["home", "today", "starred", "sources"],
  )
})

test("BAR-PICK: toggle respects the 4-maximum and the 2-minimum", () => {
  assert.deepEqual(toggleCompactNavDestination(["home", "today"], "starred"), [
    "home",
    "today",
    "starred",
  ])
  assert.deepEqual(
    toggleCompactNavDestination(["home", "today", "starred", "sources"], "all"),
    null,
  )
  assert.deepEqual(toggleCompactNavDestination(["home", "today", "starred"], "today"), [
    "home",
    "starred",
  ])
  assert.deepEqual(toggleCompactNavDestination(["home", "today"], "today"), null)
  assert.deepEqual(toggleCompactNavDestination(["home", "today"], "highlights"), [
    "home",
    "today",
    "highlights",
  ])
  assert.equal(toggleCompactNavDestination(["home", "today"], "bogus"), null)
})

test("BAR-PICK: hidden destinations are the canonical complement of the pick", () => {
  assert.deepEqual(resolveCompactNavHiddenDestinations(DEFAULT_COMPACT_NAV_DESTINATIONS), [
    "all",
    "highlights",
  ])
  assert.deepEqual(resolveCompactNavHiddenDestinations(["home", "all", "sources"]), [
    "today",
    "starred",
    "highlights",
  ])
  assert.deepEqual(resolveCompactNavHiddenDestinations(["all", "today", "starred", "sources"]), [
    "home",
    "highlights",
  ])
  assert.deepEqual(resolveCompactNavHiddenDestinations(["home", "all", "today", "starred"]), [
    "highlights",
    "sources",
  ])
  assert.deepEqual(resolveCompactNavHiddenDestinations(["home", "today", "highlights"]), [
    "all",
    "starred",
    "sources",
  ])
  // A corrupted stored pick still resolves through the visible set.
  assert.deepEqual(resolveCompactNavHiddenDestinations(["bogus"]), ["all", "highlights"])
  assert.deepEqual(resolveCompactNavHiddenDestinations(), ["all", "highlights"])
})

test("BAR-PICK: CompactNavigation renders only the picked destinations and gates the pill on them", () => {
  const componentPath = path.resolve("src/components/Navigation/CompactNavigation.jsx")
  const componentSource = fs.readFileSync(componentPath, "utf8")

  // The bar filters its items through the owner's pick, in canonical order.
  assert.ok(componentSource.includes("compactNavDestinationsState"))
  assert.ok(componentSource.includes("resolveCompactNavVisibleDestinations"))
  assert.ok(componentSource.includes("visibleDestinationKeys.includes(item.key)"))
  // A hidden active destination shows no pill (same as /history) and no active item.
  assert.ok(componentSource.includes("visibleDestinationKeys.includes(activeKey)"))
  assert.ok(!componentSource.includes("localStorage"))
})

test("BAR-PICK: the list title picker lists hidden destinations on compact only, never duplicating All", () => {
  const pickerPath = path.resolve("src/components/Article/ListTitlePickerContent.jsx")
  const pickerSource = fs.readFileSync(pickerPath, "utf8")

  // Hidden rows come from the pick, in canonical order, and only on the compact window class.
  assert.ok(pickerSource.includes("resolveCompactNavHiddenDestinations"))
  assert.ok(pickerSource.includes("compactNavDestinationsState"))
  assert.ok(pickerSource.includes("isCompact"))
  // "All folders" already covers /all, so the hidden rows never repeat it.
  assert.ok(pickerSource.includes("key !== COMPACT_NAV_DESTINATIONS.ALL"))
  assert.ok(pickerSource.includes("list-title-pick-"))
  // The bar's own icons and labels are reused for the hidden rows.
  for (const icon of ["IconHome", "IconCalendar", "IconStar", "IconHighlight", "IconFolder"]) {
    assert.ok(pickerSource.includes(icon), icon)
  }
})

test("BAR-PICK: BottomBarPicker announces the lock reason (role=status + aria-describedby)", () => {
  // The hint lives in BottomBarPicker; the shared row list it renders lives in PickRows.
  const pickerPath = path.resolve("src/components/Settings/BottomBarPicker.jsx")
  const rowsPath = path.resolve("src/components/Settings/PickRows.jsx")
  const pickerSource = fs.readFileSync(pickerPath, "utf8")
  const rowsSource = fs.readFileSync(rowsPath, "utf8")

  assert.ok(pickerSource.includes('role="status"'))
  assert.ok(rowsSource.includes("aria-describedby={disabled ? hintId : undefined}"))
  assert.ok(pickerSource.includes("id={hintId}"))
})

test("COMPACT-NAV: no persistent state contract", () => {
  const componentPath = path.resolve("src/components/Navigation/CompactNavigation.jsx")
  const utilsPath = path.resolve("src/utils/compact-navigation.js")

  const componentSource = fs.readFileSync(componentPath, "utf8")
  const utilsSource = fs.readFileSync(utilsPath, "utf8")

  // Must not import persistent stores or access Web Storage
  assert.ok(!componentSource.includes("@nanostores/persistent"))
  assert.ok(!utilsSource.includes("@nanostores/persistent"))
  assert.ok(!componentSource.includes("localStorage"))
  assert.ok(!utilsSource.includes("localStorage"))
  assert.ok(!componentSource.includes("sessionStorage"))
  assert.ok(!utilsSource.includes("sessionStorage"))
})

test("COMPACT-NAV: safe area contract and css rules", () => {
  const cssPath = path.resolve("src/components/Navigation/CompactNavigation.css")
  const cssSource = fs.readFileSync(cssPath, "utf8")

  // Safe area must use env() with a 0px fallback
  assert.ok(cssSource.includes("env(safe-area-inset-bottom, 0px)"))

  // Target size contract: height at least 48px (>= 44px)
  assert.ok(cssSource.includes("height: 48px"))
  assert.ok(cssSource.includes("min-width: 48px"))

  // Inert gap: gap: 4px between items
  assert.ok(cssSource.includes("gap: 4px"))
})

test("MOBILE-SOURCES: CompactNavigation opens the Sources page, not the drawer", () => {
  const componentPath = path.resolve("src/components/Navigation/CompactNavigation.jsx")
  const componentSource = fs.readFileSync(componentPath, "utf8")

  // The Sources tab is page navigation: no dialog semantics and no drawer invoker.
  assert.ok(componentSource.includes('handleNavigate("/sources")'))
  assert.ok(!componentSource.includes("mobile-sidebar-drawer"))
  assert.ok(!componentSource.includes("aria-haspopup"))
  assert.ok(!componentSource.includes("setMobileSidebarInvoker"))
  assert.ok(componentSource.includes('polyglot.t("sidebar.sources")'))
})

test("MOBILE-SOURCES: /sources keeps the Sources tab active", () => {
  assert.equal(resolveCompactNavActiveKey("/sources"), COMPACT_NAV_DESTINATIONS.SOURCES)
})

test("SOURCES: the medium rail opens the same Sources page under the same name", () => {
  const componentSource = fs.readFileSync(
    path.resolve("src/components/Navigation/MediumNavigation.jsx"),
    "utf8",
  )

  assert.ok(componentSource.includes('to: "/sources"'))
  assert.ok(componentSource.includes('polyglot.t("sidebar.sources")'))
  assert.ok(!componentSource.includes("sidebar.feeds"))
  // Destinations are plain links; only the Settings button at the foot opens a dialog.
  assert.equal(componentSource.match(/aria-haspopup/g)?.length, 1)
  assert.ok(componentSource.includes('aria-haspopup="dialog"'))
  assert.ok(!componentSource.includes("mobile-sidebar-drawer"))
})

test("NAV-PR1-R3: no persistent state in R2 and R3 files", () => {
  const filesToCheck = [
    "src/store/sidebarState.js",
    "src/components/Navigation/CompactNavigation.jsx",
    "src/components/Navigation/MediumNavigation.jsx",
    "src/components/Article/SidebarTrigger.jsx",
  ]

  for (const relativePath of filesToCheck) {
    const fullPath = path.resolve(relativePath)
    const content = fs.readFileSync(fullPath, "utf8")

    // Neither localStorage nor sessionStorage should be referenced
    if (relativePath !== "src/store/sidebarState.js") {
      assert.ok(
        !content.includes("@nanostores/persistent"),
        `${relativePath} must not use persistent stores`,
      )
    }
    assert.ok(!content.includes("localStorage"), `${relativePath} must not access localStorage`)
    assert.ok(!content.includes("sessionStorage"), `${relativePath} must not access sessionStorage`)
  }
})

test("BAR-PICK: an older app drops highlights and still shows a valid two-key bar", () => {
  // Builds before Highlights know only these keys. They drop the unknown key from a stored pick.
  const OLDER_APP_KEYS = new Set(["home", "all", "today", "starred", "sources"])
  const storedPick = ["home", "highlights", "sources"]
  const knownToOlderApp = storedPick.filter((key) => OLDER_APP_KEYS.has(key))
  assert.deepEqual(sanitizeCompactNavDestinations(knownToOlderApp), ["home", "sources"])
  assert.deepEqual(resolveCompactNavVisibleDestinations(knownToOlderApp), ["home", "sources"])
})

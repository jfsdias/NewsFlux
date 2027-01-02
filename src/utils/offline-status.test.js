/* eslint-disable import/extensions -- Native ESM tests import sibling helpers directly. */

import assert from "node:assert/strict"
import test from "node:test"

import {
  getOfflineMarkReserve,
  getOfflineNoticeStatus,
  OFFLINE_MARK_BARS,
  OFFLINE_MARK_SIZE,
  OFFLINE_NOTICE_FULL_MS,
  shouldExpandOfflineNotice,
  shouldShowOfflineMark,
} from "./offline-status.js"

test("OFFLINE_NOTICE_FULL_MS is 5 seconds", () => {
  assert.equal(OFFLINE_NOTICE_FULL_MS, 5000)
})

test("only offline states are shrinkable; connecting, pending and syncing stay as they are", () => {
  assert.equal(getOfflineNoticeStatus({}), null)
  assert.equal(getOfflineNoticeStatus({ connecting: true }).shrinkable, false)
  assert.equal(getOfflineNoticeStatus({ pendingCount: 1 }).shrinkable, false)
  assert.equal(getOfflineNoticeStatus({ pendingCount: 1, syncing: true }).shrinkable, false)

  const offline = getOfflineNoticeStatus({ available: true, unreachable: true })
  assert.equal(offline.kind, "offline")
  assert.equal(offline.icon, "cloud")
  assert.equal(offline.shrinkable, true)

  const offlinePending = getOfflineNoticeStatus({
    available: true,
    unreachable: true,
    pendingCount: 2,
  })
  assert.equal(offlinePending.kind, "offline-pending")
  assert.equal(offlinePending.icon, "cloud")
  assert.equal(offlinePending.shrinkable, true)
})

test("expands for 5s when offline begins, on the first waiting change, and on return to screen", () => {
  const connecting = getOfflineNoticeStatus({ connecting: true })
  const offline = getOfflineNoticeStatus({ available: true, unreachable: true })
  const offlinePending = getOfflineNoticeStatus({
    available: true,
    unreachable: true,
    pendingCount: 1,
  })

  // Begins offline from null or connecting.
  assert.equal(shouldExpandOfflineNotice(null, offline), true)
  assert.equal(shouldExpandOfflineNotice(connecting, offline), true)
  assert.equal(shouldExpandOfflineNotice(null, offlinePending), true)

  // First change starts waiting while already offline.
  assert.equal(shouldExpandOfflineNotice(offline, offlinePending), true)

  // Subsequent changes while already waiting do not re-expand.
  assert.equal(shouldExpandOfflineNotice(offlinePending, offlinePending), false)
  // Staying offline with no change does not re-expand.
  assert.equal(shouldExpandOfflineNotice(offline, offline), false)

  // Returning to the screen still offline re-expands.
  assert.equal(shouldExpandOfflineNotice(offline, offline, { returnedToScreen: true }), true)
  assert.equal(
    shouldExpandOfflineNotice(offlinePending, offlinePending, { returnedToScreen: true }),
    true,
  )

  // Transient states never use the expand/shrink lifecycle.
  assert.equal(shouldExpandOfflineNotice(null, connecting), false)
  assert.equal(shouldExpandOfflineNotice(connecting, connecting, { returnedToScreen: true }), false)
})

test("getOfflineMarkReserve combines OFFLINE_MARK_SIZE with the rail or bar gap", () => {
  assert.equal(OFFLINE_MARK_SIZE, 26)
  assert.equal(getOfflineMarkReserve(2), 28)
  assert.equal(getOfflineMarkReserve(8), 34)
  assert.equal(getOfflineMarkReserve(10), 36)
})

test("shouldShowOfflineMark assigns the mark to the story bar when reading, or the window nav otherwise", () => {
  const hidden = {
    hasActiveContent: false,
    offlineMarkShown: false,
    sidebarCollapsed: false,
    windowClass: "COMPACT",
  }
  assert.equal(shouldShowOfflineMark({ bar: OFFLINE_MARK_BARS.COMPACT_NAV, ...hidden }), false)

  // Story open: only reader-bar / reader-rail carry it; window navigation bars stay clear.
  for (const windowClass of ["COMPACT", "MEDIUM", "DESKTOP"]) {
    assert.equal(
      shouldShowOfflineMark({
        bar: OFFLINE_MARK_BARS.READER_BAR,
        windowClass,
        hasActiveContent: true,
        offlineMarkShown: true,
      }),
      true,
    )
    assert.equal(
      shouldShowOfflineMark({
        bar: OFFLINE_MARK_BARS.READER_RAIL,
        windowClass,
        hasActiveContent: true,
        offlineMarkShown: true,
      }),
      true,
    )
    for (const navBar of [
      OFFLINE_MARK_BARS.COMPACT_NAV,
      OFFLINE_MARK_BARS.MEDIUM_NAV,
      OFFLINE_MARK_BARS.SIDEBAR,
    ]) {
      assert.equal(
        shouldShowOfflineMark({
          bar: navBar,
          windowClass,
          hasActiveContent: true,
          offlineMarkShown: true,
        }),
        false,
      )
    }
  }

  // No story open: COMPACT -> CompactNavigation, MEDIUM -> MediumNavigation, DESKTOP -> Sidebar.
  assert.equal(
    shouldShowOfflineMark({
      bar: OFFLINE_MARK_BARS.COMPACT_NAV,
      windowClass: "COMPACT",
      offlineMarkShown: true,
    }),
    true,
  )
  assert.equal(
    shouldShowOfflineMark({
      bar: OFFLINE_MARK_BARS.MEDIUM_NAV,
      windowClass: "COMPACT",
      offlineMarkShown: true,
    }),
    false,
  )
  assert.equal(
    shouldShowOfflineMark({
      bar: OFFLINE_MARK_BARS.MEDIUM_NAV,
      windowClass: "MEDIUM",
      offlineMarkShown: true,
    }),
    true,
  )
  assert.equal(
    shouldShowOfflineMark({
      bar: OFFLINE_MARK_BARS.SIDEBAR,
      windowClass: "DESKTOP",
      offlineMarkShown: true,
      sidebarCollapsed: false,
    }),
    true,
  )
  assert.equal(
    shouldShowOfflineMark({
      bar: OFFLINE_MARK_BARS.SIDEBAR,
      windowClass: "DESKTOP",
      offlineMarkShown: true,
      sidebarCollapsed: true,
    }),
    false,
  )
})

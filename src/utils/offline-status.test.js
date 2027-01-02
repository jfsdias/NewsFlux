/* eslint-disable import/extensions -- Native ESM tests import sibling helpers directly. */

import assert from "node:assert/strict"
import test from "node:test"

import {
  getOfflineNoticeStatus,
  OFFLINE_NOTICE_FULL_MS,
  shouldExpandOfflineNotice,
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

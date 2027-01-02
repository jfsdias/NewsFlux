// Rules for the offline status notice (OfflineStatus.jsx) and bar-hosted mark (OfflineMark.jsx):
// which state is shown, when the full text stays on screen for 5 seconds before shrinking to the
// cloud mark, how much room the mark takes from a bar, and which bar carries it.

// eslint-disable-next-line import/extensions
import { WINDOW_CLASSES } from "./window-class.js"

export const OFFLINE_NOTICE_FULL_MS = 5000
export const OFFLINE_MARK_SIZE = 26

export const getOfflineMarkReserve = (gap = 0) => OFFLINE_MARK_SIZE + gap

export const OFFLINE_MARK_BARS = Object.freeze({
  COMPACT_NAV: "compact-nav",
  MEDIUM_NAV: "medium-nav",
  READER_BAR: "reader-bar",
  READER_RAIL: "reader-rail",
  SIDEBAR: "sidebar",
})

/**
 * Whether this bar should draw the offline cloud mark now.
 * Reading a story puts it on the story's bar or rail; otherwise on the active window navigation.
 *
 * @param {{ bar: string, hasActiveContent?: boolean, offlineMarkShown?: boolean, sidebarCollapsed?: boolean, windowClass?: string }} options
 */
export const shouldShowOfflineMark = ({
  bar,
  hasActiveContent = false,
  offlineMarkShown = false,
  sidebarCollapsed = false,
  windowClass,
}) => {
  if (!offlineMarkShown) {
    return false
  }
  if (bar === OFFLINE_MARK_BARS.READER_BAR || bar === OFFLINE_MARK_BARS.READER_RAIL) {
    return Boolean(hasActiveContent)
  }
  if (hasActiveContent) {
    return false
  }
  if (bar === OFFLINE_MARK_BARS.COMPACT_NAV) {
    return windowClass === WINDOW_CLASSES.COMPACT
  }
  if (bar === OFFLINE_MARK_BARS.MEDIUM_NAV) {
    return windowClass === WINDOW_CLASSES.MEDIUM
  }
  if (bar === OFFLINE_MARK_BARS.SIDEBAR) {
    return windowClass === WINDOW_CLASSES.DESKTOP && !sidebarCollapsed
  }
  return false
}

/**
 * Classifies the current offline state into the notice descriptor, or `null` when nothing is shown.
 *
 * @param {{ available?: boolean, connecting?: boolean, unreachable?: boolean, pendingCount?: number, syncing?: boolean }} state
 */
export const getOfflineNoticeStatus = ({
  available = false,
  connecting = false,
  unreachable = false,
  pendingCount = 0,
  syncing = false,
} = {}) => {
  if (unreachable && (available || pendingCount > 0)) {
    return pendingCount > 0
      ? {
          kind: "offline-pending",
          key: "offline.status_offline_pending",
          icon: "cloud",
          shrinkable: true,
        }
      : {
          kind: "offline",
          key: "offline.status_offline",
          icon: "cloud",
          shrinkable: true,
        }
  }
  if (pendingCount > 0) {
    return syncing
      ? { kind: "syncing", key: "offline.status_syncing", icon: "sync", shrinkable: false }
      : { kind: "pending", key: "offline.status_pending", icon: "sync", shrinkable: false }
  }
  if (connecting && !unreachable) {
    return {
      kind: "connecting",
      key: "offline.status_connecting",
      icon: "sync",
      shrinkable: false,
    }
  }
  return null
}

/**
 * Whether the notice must show in full for 5 seconds on this transition or screen return.
 *
 * @param {{ shrinkable?: boolean, kind?: string } | null | undefined} prevStatus
 * @param {{ shrinkable?: boolean, kind?: string } | null | undefined} nextStatus
 * @param {{ returnedToScreen?: boolean }} [options]
 */
export const shouldExpandOfflineNotice = (
  prevStatus,
  nextStatus,
  { returnedToScreen = false } = {},
) => {
  if (!nextStatus?.shrinkable) {
    return false
  }
  if (returnedToScreen) {
    return true
  }
  if (!prevStatus?.shrinkable) {
    return true
  }
  // First change waiting while already offline expands the notice again; later changes do not.
  return prevStatus.kind === "offline" && nextStatus.kind === "offline-pending"
}

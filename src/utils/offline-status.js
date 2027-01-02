// Rules for the offline status notice (OfflineStatus.jsx): which state is shown, when the full
// text stays on screen for 5 seconds before shrinking to the cloud mark, and which transient
// states stay untouched.

export const OFFLINE_NOTICE_FULL_MS = 5000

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
 * @param {ReturnType<typeof getOfflineNoticeStatus>} prevStatus
 * @param {ReturnType<typeof getOfflineNoticeStatus>} nextStatus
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

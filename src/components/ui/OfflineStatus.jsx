import { IconCloud, IconSync } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useLayoutEffect, useState } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { offlineMarkShownState, offlineState } from "@/store/offlineState"
import {
  getOfflineNoticeStatus,
  OFFLINE_NOTICE_FULL_MS,
  shouldExpandOfflineNotice,
} from "@/utils/offline-status"

import "./OfflineStatus.css"

const ICONS = {
  cloud: IconCloud,
  sync: IconSync,
}

// A quiet, non-interactive notice: reading continues from saved articles, and changes made
// offline are sent once the server answers again. Offline states show in full for 5 seconds, then
// hand off the visual cloud mark to whichever bar currently owns the screen while keeping the
// sentence in the live region.
const OfflineStatus = () => {
  const { polyglot } = useStore(polyglotState)
  const state = useStore(offlineState)
  const status = getOfflineNoticeStatus(state)

  const [isFull, setIsFull] = useState(() => Boolean(status?.shrinkable))
  const [expansionEpoch, setExpansionEpoch] = useState(0)
  const [prevStatus, setPrevStatus] = useState(status)

  const statusKind = status?.kind ?? null
  const prevStatusKind = prevStatus?.kind ?? null
  if (statusKind !== prevStatusKind) {
    setPrevStatus(status)
    if (!status?.shrinkable) {
      setIsFull(false)
    } else if (shouldExpandOfflineNotice(prevStatus, status)) {
      setIsFull(true)
      setExpansionEpoch((count) => count + 1)
    }
  }

  const isShrinkable = Boolean(status?.shrinkable)
  const isMark = isShrinkable && !isFull

  useEffect(() => {
    if (!isShrinkable || !isFull) {
      return
    }
    const timer = globalThis.setTimeout(() => setIsFull(false), OFFLINE_NOTICE_FULL_MS)
    return () => globalThis.clearTimeout(timer)
  }, [expansionEpoch, isFull, isShrinkable])

  useEffect(() => {
    if (!isShrinkable) {
      return
    }
    const handleVisibility = () => {
      const current = statusKind ? { kind: statusKind, shrinkable: isShrinkable } : null
      if (
        document.visibilityState === "visible" &&
        shouldExpandOfflineNotice(current, current, { returnedToScreen: true })
      ) {
        setIsFull(true)
        setExpansionEpoch((count) => count + 1)
      }
    }
    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [isShrinkable, statusKind])

  useLayoutEffect(() => {
    offlineMarkShownState.set(isMark)
    return () => offlineMarkShownState.set(false)
  }, [isMark])

  const Icon = status ? ICONS[status.icon] : null

  return (
    <div aria-live="polite" className="offline-status-region">
      {status && (
        <p className={classNames("offline-status", { "a11y-visually-hidden": isMark })}>
          {!isMark && Icon && <Icon aria-hidden="true" className="offline-status-icon" />}
          <span>{polyglot.t(status.key, { smart_count: state.pendingCount })}</span>
        </p>
      )}
    </div>
  )
}

export default OfflineStatus

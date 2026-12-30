import { IconCloud, IconSync } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { offlineState } from "@/store/offlineState"

import "./OfflineStatus.css"

const getStatus = ({ available, connecting, unreachable, pendingCount, syncing }) => {
  if (unreachable && (available || pendingCount > 0)) {
    return pendingCount > 0
      ? { key: "offline.status_offline_pending", Icon: IconCloud }
      : { key: "offline.status_offline", Icon: IconCloud }
  }
  if (pendingCount > 0) {
    return syncing
      ? { key: "offline.status_syncing", Icon: IconSync }
      : { key: "offline.status_pending", Icon: IconSync }
  }
  if (connecting && !unreachable) {
    return { key: "offline.status_connecting", Icon: IconSync }
  }
  return null
}

// A quiet, non-interactive notice: reading continues from saved articles, and changes made
// offline are sent once the server answers again. It also says that a slow server is being waited for
// while the app opens. A live region without the "status" role, which
// the app's own notices (and its tests) already use.
const OfflineStatus = () => {
  const { polyglot } = useStore(polyglotState)
  const state = useStore(offlineState)
  const status = getStatus(state)

  return (
    <div aria-live="polite" className="offline-status-region">
      {status && (
        <p className="offline-status">
          <status.Icon aria-hidden="true" className="offline-status-icon" />
          <span>{polyglot.t(status.key, { smart_count: state.pendingCount })}</span>
        </p>
      )}
    </div>
  )
}

export default OfflineStatus

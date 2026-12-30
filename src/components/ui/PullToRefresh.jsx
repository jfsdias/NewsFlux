import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import usePullToRefresh from "@/hooks/usePullToRefresh"

import "./PullToRefresh.css"

const LABEL_KEYS = {
  idle: "article_list.pull_to_refresh_pull",
  pulling: "article_list.pull_to_refresh_pull",
  ready: "article_list.pull_to_refresh_release",
  refreshing: "article_list.pull_to_refresh_refreshing",
}

/**
 * The pull at the top of a scrolling page and the pill that answers it: the page itself is not
 * drawn again while the finger moves. Goes first inside the scroller (see usePullToRefresh).
 */
const PullToRefresh = ({ enabled, onRefresh, scrollRef, scrollRootRevision }) => {
  const { polyglot } = useStore(polyglotState)
  const { phase, pull } = usePullToRefresh({ enabled, onRefresh, scrollRef, scrollRootRevision })

  return (
    <div
      aria-live="polite"
      className={`pull-to-refresh pull-to-refresh-${phase}`}
      role="status"
      style={{ "--pull-to-refresh-progress": Math.min(1, pull / 48) }}
    >
      {phase !== "idle" && (
        <span className="pull-to-refresh-label">{polyglot.t(LABEL_KEYS[phase])}</span>
      )}
    </div>
  )
}

export default PullToRefresh

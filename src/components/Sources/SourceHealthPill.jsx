import { Button, Popover } from "@arco-design/web-react"
import { IconClockCircle, IconCloseCircle } from "@arco-design/web-react/icon"
import { useRef, useState } from "react"

import { FullDate } from "@/components/ui/TimeLabel"
import describeFeedError from "@/utils/feed-error-copy"

// Status never rests on colour alone: Error is a crossed circle, Stale a clock. The word is always
// beside it, so the icon is decorative.
export const SourceStatusIcon = ({ status }) => {
  if (status === "error") {
    return <IconCloseCircle aria-hidden="true" className="source-status-icon" />
  }
  if (status === "stale") {
    return <IconClockCircle aria-hidden="true" className="source-status-icon" />
  }
  return null
}

// Soft status pill. Always carries text: colour alone never says what is wrong. A healthy source
// shows no pill at all (the caller does not render one for "ok").
export const SourceHealthPill = ({ polyglot, status }) => (
  <span className={`source-pill source-pill--${status}`}>
    <SourceStatusIcon status={status} />
    {polyglot.t(`sources.pill_${status}`)}
  </span>
)

// The Error pill is a button: it opens the provider's error message with a retry, as the
// sidebar's feed-health indicator does.
export const SourceErrorPill = ({ feed, polyglot, retrying, onRetry }) => {
  const [visible, setVisible] = useState(false)
  const triggerRef = useRef(null)
  const detailsId = `source-health-details-${feed.id}`
  const detailsLabel = polyglot.t("sidebar.feed_update_error")
  const errorCopy = describeFeedError(feed.parsing_error_message)

  const changeVisibility = (nextVisible) => {
    setVisible(nextVisible)
    if (!nextVisible) {
      globalThis.requestAnimationFrame(() =>
        /** @type {HTMLElement | null} */ (triggerRef.current)?.focus({ preventScroll: true }),
      )
    }
  }

  return (
    <Popover
      className="feed-health-popover"
      escToClose={false}
      getPopupContainer={() => document.body}
      popupVisible={visible}
      position="bottom"
      trigger="click"
      content={
        <div
          aria-label={`${detailsLabel}: ${feed.title}`}
          className="feed-health-details"
          data-testid={detailsId}
          id={detailsId}
          role="dialog"
          onKeyDownCapture={(event) => {
            if (event.key === "Escape") {
              event.preventDefault()
              event.stopPropagation()
              changeVisibility(false)
            }
          }}
        >
          <div className="feed-health-details-title">{detailsLabel}</div>
          <div className="feed-health-friendly-message">
            {polyglot.t(`sources.attention.error.${errorCopy.key}`)}
          </div>
          <div className="feed-health-error-message">{errorCopy.details}</div>
          {feed.checked_at && (
            <div className="feed-health-checked-at">
              <span>{polyglot.t("feed_table.table_checked_at")}</span>
              <FullDate value={feed.checked_at} />
            </div>
          )}
          <Button
            className="feed-health-retry"
            disabled={retrying}
            loading={retrying}
            type="button"
            onClick={() => onRetry(feed)}
          >
            {polyglot.t("sidebar.context_menu.refresh_feed")}
          </Button>
        </div>
      }
      onVisibleChange={changeVisibility}
    >
      <button
        ref={triggerRef}
        aria-controls={detailsId}
        aria-expanded={visible}
        aria-haspopup="dialog"
        aria-label={polyglot.t("sidebar.feed_update_error_for_feed", { feed: feed.title })}
        className="source-pill-button"
        data-feed-health-trigger={feed.id}
        type="button"
        onKeyDown={(event) => {
          if (event.key === "Escape" && visible) {
            event.preventDefault()
            event.stopPropagation()
            changeVisibility(false)
          }
        }}
      >
        <SourceHealthPill polyglot={polyglot} status="error" />
      </button>
    </Popover>
  )
}

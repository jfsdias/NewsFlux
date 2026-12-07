import {
  IconArrowLeft,
  IconArrowRight,
  IconLaunch,
  IconShareExternal,
  IconStar,
  IconStarFill,
} from "@arco-design/web-react/icon"
import classNames from "classnames"
import { memo } from "react"
import { createPortal } from "react-dom"

import "./ReaderActionBar.css"

/**
 * Compact-window bottom action bar of the reader. It takes the slot the compact bottom navigation
 * leaves while an article is open and follows the top bar's scroll-hide state.
 *
 * Rendered into document.body so no reader ancestor can become its fixed-position containing block.
 */
const ReaderActionBar = ({
  isStarred,
  isVisible,
  label,
  navigationItems,
  onOpenOriginal,
  onShare = null,
  onToggleStar,
  openOriginalLabel,
  shareLabel,
  starLabel,
  visibilityState,
}) =>
  createPortal(
    <nav
      aria-label={label}
      className={classNames("reader-action-bar", { "reader-action-bar--hidden": !isVisible })}
      data-chrome-state={visibilityState}
      data-testid="reader-action-bar"
    >
      <div className="reader-action-bar__items">
        {navigationItems.map(({ disabled, key, label: itemLabel, onClick }) => {
          const Icon = key === "previous" ? IconArrowLeft : IconArrowRight
          return (
            <button
              key={key}
              aria-label={itemLabel}
              className="reader-action-bar__item"
              data-action={key}
              disabled={disabled}
              type="button"
              onClick={onClick}
            >
              <Icon aria-hidden="true" />
              <span className="reader-action-bar__label">{itemLabel}</span>
            </button>
          )
        })}
        <button
          aria-label={starLabel}
          aria-pressed={Boolean(isStarred)}
          className="reader-action-bar__item"
          data-action="star"
          type="button"
          onClick={onToggleStar}
        >
          {isStarred ? (
            <IconStarFill aria-hidden="true" style={{ color: "var(--nf-favorite)" }} />
          ) : (
            <IconStar aria-hidden="true" />
          )}
          <span className="reader-action-bar__label">{starLabel}</span>
        </button>
        {onShare && (
          <button
            aria-label={shareLabel}
            className="reader-action-bar__item"
            data-action="share"
            type="button"
            onClick={onShare}
          >
            <IconShareExternal aria-hidden="true" />
            <span className="reader-action-bar__label">{shareLabel}</span>
          </button>
        )}
        <button
          aria-label={openOriginalLabel}
          className="reader-action-bar__item"
          data-action="open-original"
          type="button"
          onClick={onOpenOriginal}
        >
          <IconLaunch aria-hidden="true" />
          <span className="reader-action-bar__label">{openOriginalLabel}</span>
        </button>
      </div>
    </nav>,
    document.body,
  )

ReaderActionBar.displayName = "ReaderActionBar"

export default memo(ReaderActionBar)

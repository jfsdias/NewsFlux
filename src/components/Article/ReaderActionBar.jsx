import classNames from "classnames"
import { memo } from "react"
import { createPortal } from "react-dom"

import OfflineMark from "@/components/ui/OfflineMark"
import { useReaderThemeAttribute } from "@/hooks/useReaderSurface"
import { OFFLINE_MARK_BARS } from "@/utils/offline-status"

import "./ReaderActionBar.css"

/**
 * Compact-window bottom action bar of the reader (Tier 1 of docs/design/READER_ACTION_HIERARCHY.md).
 * It takes the slot the compact bottom navigation leaves while an article is open and follows the
 * top bar's scroll-hide state.
 *
 * Rendered into document.body so no reader ancestor can become its fixed-position containing block.
 *
 * @param {{ isVisible: boolean, items: Array<{ key: string, label: string, ariaLabel?: string, icon: import("react").ReactNode, disabled?: boolean, pressed?: boolean, popup?: import("react").AriaAttributes["aria-haspopup"], expanded?: boolean, triggerAttr?: Record<string, string|boolean>, onClick: () => void }>, label: string, visibilityState: string }} props
 */
const ReaderActionBar = ({ isVisible, items, label, visibilityState }) => {
  // Outside .article-container, so it carries the reader theme itself (ReaderThemes.css).
  const readerTheme = useReaderThemeAttribute()

  return createPortal(
    <nav
      aria-label={label}
      className={classNames("reader-action-bar", { "reader-action-bar--hidden": !isVisible })}
      data-chrome-state={visibilityState}
      data-reader-theme={readerTheme}
      data-testid="reader-action-bar"
    >
      <div className="reader-action-bar__items nf-glass-bar">
        {items.map(
          ({
            ariaLabel,
            disabled,
            expanded,
            icon,
            key,
            label: itemLabel,
            onClick,
            popup,
            pressed,
            triggerAttr,
          }) => (
            <button
              key={key}
              aria-expanded={expanded}
              aria-haspopup={popup}
              aria-label={ariaLabel ?? itemLabel}
              aria-pressed={pressed}
              className="reader-action-bar__item"
              data-action={key}
              disabled={disabled}
              type="button"
              onClick={onClick}
              {...triggerAttr}
            >
              {icon}
              <span aria-hidden="true" className="reader-action-bar__label">
                {itemLabel}
              </span>
            </button>
          ),
        )}
        <OfflineMark bar={OFFLINE_MARK_BARS.READER_BAR} />
      </div>
    </nav>,
    document.body,
  )
}

ReaderActionBar.displayName = "ReaderActionBar"

export default memo(ReaderActionBar)

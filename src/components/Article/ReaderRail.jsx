import classNames from "classnames"
import { memo } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import "./ReaderRail.css"

/**
 * The immersive reader's side rail: round glass buttons (44px or more) stacked on the trailing
 * edge, holding the reader's main actions (order: resolveReaderRailOrder). Colour is an accent
 * only: every button has its icon, an accessible name and a tooltip, and toggles report
 * aria-pressed. It follows the reader chrome's scroll-hide state. An item with `text` is a pill with
 * that visible label; `otherText` holds its room, so the bar does not move when the label changes.
 *
 * @param {{ isVisible: boolean, items: Array<{ key: string, label: string, icon: import("react").ReactNode, text?: string, otherText?: string, tone?: "later" | "dismiss" | "summarize", busy?: boolean, disabled?: boolean, pressed?: boolean, popup?: string, expanded?: boolean, triggerAttr?: Record<string, string | boolean>, onClick: () => void }>, label: string, visibilityState: string }} props
 */
const ReaderRail = ({ isVisible, items, label, tooltipPosition = "left", visibilityState }) => (
  <nav
    aria-label={label}
    className={classNames("reader-rail", { "reader-rail--hidden": !isVisible })}
    data-chrome-state={visibilityState}
    data-testid="reader-rail"
  >
    {items.map(
      ({
        busy,
        disabled,
        expanded,
        icon,
        key,
        label: itemLabel,
        onClick,
        otherText,
        popup,
        pressed,
        text,
        tone,
        triggerAttr,
      }) => {
        const button = (
          <button
            key={key}
            aria-busy={busy || undefined}
            aria-expanded={expanded}
            aria-haspopup={popup}
            aria-label={itemLabel}
            aria-pressed={pressed}
            data-action={key}
            data-tone={tone}
            disabled={disabled}
            type="button"
            className={classNames("reader-rail__button nf-round-glass", {
              "reader-rail__button--pill reader-pill": text,
            })}
            onClick={onClick}
            {...triggerAttr}
          >
            <span aria-hidden="true" className="reader-rail__icon">
              {icon}
            </span>
            {text && (
              <span className="reader-pill__label" data-other={otherText}>
                <span>{text}</span>
              </span>
            )}
          </button>
        )
        // The tooltip wraps a disabled child in a span that takes over its class; a disabled
        // button keeps its own shape and goes without a tooltip (its name is still announced).
        return disabled ? (
          button
        ) : (
          <CustomTooltip key={key} mini content={itemLabel} position={tooltipPosition}>
            {button}
          </CustomTooltip>
        )
      },
    )}
  </nav>
)

ReaderRail.displayName = "ReaderRail"

export default memo(ReaderRail)

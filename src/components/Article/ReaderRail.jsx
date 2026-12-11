import classNames from "classnames"
import { memo } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import "./ReaderRail.css"

/**
 * The immersive reader's side rail: round glass buttons (44px or more) stacked on the trailing
 * edge, holding the reader's main actions (order: resolveReaderRailOrder). Colour is an accent
 * only: every button has its icon, an accessible name and a tooltip, and toggles report
 * aria-pressed. It follows the reader chrome's scroll-hide state.
 *
 * @param {{ isVisible: boolean, items: Array<{ key: string, label: string, icon: import("react").ReactNode, tone?: "later" | "dismiss" | "summarize", disabled?: boolean, pressed?: boolean, popup?: string, expanded?: boolean, triggerAttr?: Record<string, string | boolean>, onClick: () => void }>, label: string, visibilityState: string }} props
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
        disabled,
        expanded,
        icon,
        key,
        label: itemLabel,
        onClick,
        popup,
        pressed,
        tone,
        triggerAttr,
      }) => (
        <CustomTooltip key={key} mini content={itemLabel} position={tooltipPosition}>
          <button
            aria-expanded={expanded}
            aria-haspopup={popup}
            aria-label={itemLabel}
            aria-pressed={pressed}
            className="reader-rail__button nf-round-glass"
            data-action={key}
            data-tone={tone}
            disabled={disabled}
            type="button"
            onClick={onClick}
            {...triggerAttr}
          >
            <span aria-hidden="true" className="reader-rail__icon">
              {icon}
            </span>
          </button>
        </CustomTooltip>
      ),
    )}
  </nav>
)

ReaderRail.displayName = "ReaderRail"

export default memo(ReaderRail)

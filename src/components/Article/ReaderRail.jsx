import classNames from "classnames"
import { memo } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import OfflineMark from "@/components/ui/OfflineMark"
import RailActionCell from "@/components/ui/RailActionCell"
import { OFFLINE_MARK_BARS } from "@/utils/offline-status"
import { spokenName } from "@/utils/rail-cell"
import "./ReaderRail.css"

/**
 * The immersive reader's side rail: round glass buttons (44px or more) stacked on the trailing
 * edge, holding the reader's main actions (order: resolveReaderRailOrder). Colour is an accent
 * only: every button has its icon, an accessible name and a tooltip, and toggles report
 * aria-pressed. It follows the reader chrome's scroll-hide state. An item with `text` is a pill with
 * that visible label; `otherText` holds its room, so the bar does not move when the label changes.
 * With `words` (the side rail, where they fit: fitWordedRail) each button has its `word` under it,
 * and its accessible name is `spoken`, or the name led by the word where it does not say it.
 *
 * @param {{ isBarLayout?: boolean, words?: { gap: number } | null, ref?: import("react").Ref<HTMLElement>, isVisible: boolean, items: Array<{ word?: string, spoken?: string, key: string, label: string, icon: import("react").ReactNode, text?: string, otherText?: string, tone?: "later" | "summarize", busy?: boolean, disabled?: boolean, pressed?: boolean, popup?: import("react").AriaAttributes["aria-haspopup"], expanded?: boolean, triggerAttr?: Record<string, string | boolean>, onClick: () => void }>, label: string, tooltipPosition?: import("@arco-design/web-react").TooltipProps["position"], visibilityState: string }} props
 */
const ReaderRail = ({
  isBarLayout = false,
  isVisible,
  items,
  label,
  ref,
  tooltipPosition = "left",
  visibilityState,
  words = null,
}) => (
  <nav
    ref={ref}
    aria-label={label}
    className={classNames("reader-rail", { "reader-rail--hidden": !isVisible })}
    data-chrome-state={visibilityState}
    data-rail-tight={(words && words.gap < 8) || undefined}
    data-rail-words={words ? true : undefined}
    data-testid="reader-rail"
  >
    {!isBarLayout && <OfflineMark bar={OFFLINE_MARK_BARS.READER_RAIL} />}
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
        spoken,
        text,
        tone,
        triggerAttr,
        word,
      }) => {
        const shownWord = words ? word : null
        const name = shownWord ? (spoken ?? spokenName(itemLabel, shownWord)) : itemLabel
        const button = (
          <button
            aria-busy={busy || undefined}
            aria-expanded={expanded}
            aria-haspopup={popup}
            aria-label={name}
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
        // A tooltip that only repeats the written word adds nothing.
        return (
          <RailActionCell key={key} word={shownWord}>
            {disabled ? (
              button
            ) : (
              <CustomTooltip
                mini
                content={itemLabel}
                disabled={itemLabel === shownWord}
                position={tooltipPosition}
              >
                {button}
              </CustomTooltip>
            )}
          </RailActionCell>
        )
      },
    )}
    {isBarLayout && <OfflineMark bar={OFFLINE_MARK_BARS.READER_BAR} />}
  </nav>
)

ReaderRail.displayName = "ReaderRail"

export default memo(ReaderRail)

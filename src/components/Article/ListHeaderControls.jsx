import { Button } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useLayoutEffect, useRef } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import RailActionCell from "@/components/ui/RailActionCell"
import { useTimeLabels } from "@/hooks/useDateLabels"
import useListLine from "@/hooks/useListLine"
import { listRailWordsState } from "@/hooks/useListRailFit"
import { spokenName } from "@/utils/rail-cell"

/**
 * @param {Object} props
 * @param {boolean} [props.active]
 * @param {import("react").Ref<HTMLButtonElement>} [props.buttonRef]
 * @param {string} [props.className]
 * @param {string} [props.controls]
 * @param {boolean} [props.expanded]
 * @param {"dialog" | "grid" | "listbox" | "menu" | "tree" | boolean | null} [props.hasPopup] null: it opens nothing
 * @param {import("react").ReactNode} [props.icon]
 * @param {boolean} [props.plain]
 * @param {string | null} [props.railWord]
 * @param {string} props.tooltip
 * @param {boolean} [props.unavailable]
 * @param {() => void} [props.onClick]
 */
export const ActiveButton = ({
  active,
  buttonRef,
  className,
  controls,
  expanded,
  hasPopup = "dialog",
  icon,
  plain = false,
  railWord = null,
  tooltip,
  unavailable = false,
  onClick,
}) => {
  const hasWords = useStore(listRailWordsState)
  return (
    <RailActionCell word={railWord}>
      <CustomTooltip mini content={tooltip} disabled={hasWords && tooltip === railWord}>
        <Button
          ref={buttonRef}
          aria-controls={controls}
          aria-disabled={unavailable || undefined}
          aria-expanded={expanded}
          aria-haspopup={hasPopup ?? undefined}
          aria-label={spokenName(tooltip, railWord)}
          icon={icon}
          shape="circle"
          size="small"
          className={classNames(
            plain ? "list-header-button" : "nf-glass-control",
            {
              "list-header-button-active": plain && active,
              "nf-glass-control-active": !plain && active,
            },
            className,
          )}
          onClick={unavailable ? undefined : onClick}
        />
      </CustomTooltip>
    </RailActionCell>
  )
}

// Phones: a source name that does not fit its row at full size steps down a size and may take two
// lines instead of being cut to "MUNDO M…" beside the search and options buttons (useTitleWrap
// measures the row; the character count cannot tell).
export const COMPACT_TITLE_WRAP_CLASS = "list-header-name-long"

/**
 * "Updated 2 minutes ago", kept up to date without touching the list itself. The phone header
 * (`compact`) has little room between the pills and its buttons: its time is short, and gives up
 * its words as the room goes (SearchAndSortBar.css). Never cut.
 */
export const UpdatedLabel = ({ compact = false, menu = false, polyglot, updatedAt }) => {
  const { generateCompactRelativeTime, generateCompactTimeAgo, generateRelativeTime } =
    useTimeLabels()

  if (!updatedAt) {
    return null
  }

  const date = new Date(updatedAt).toISOString()
  const time = compact ? generateCompactTimeAgo(date) : generateRelativeTime(date, false)
  const label = polyglot.t("article_list.updated_at", { time })

  if (menu) {
    return label
  }

  return (
    <span className="list-header-meta list-header-updated">
      {compact ? (
        <>
          <span className="list-header-updated-full">{label}</span>
          <span className="list-header-updated-time">{time}</span>
          <span className="list-header-updated-brief">{generateCompactRelativeTime(date)}</span>
        </>
      ) : (
        label
      )}
    </span>
  )
}

/**
 * The count over its age, at the end of a phone's pill row, in two lines at most. The real strings
 * are measured before the paint, in the font in use. What gives way, in this order: "Updated",
 * "ago", the age; then the number goes over its word; then, where not even that fits, the selected
 * pill gives up its word (SearchAndSortBar.css), and only then the count's.
 *
 * What a bulk mark or its Undo says takes the count's place in the same height: it wraps, the selected
 * pill gives up its word, and then the type steps down.
 */
export const CompactListStatus = ({ countLabel, number, polyglot, updatedAt }) => {
  const [statusRef, said] = useListLine()

  useLayoutEffect(() => {
    const status = statusRef.current
    if (!status) {
      return
    }
    const digits = status.querySelector(".list-header-count-number")
    const word = status.querySelector(".list-header-count-word")
    const times = [...status.querySelectorAll(".list-header-updated > span")]
    const row = status.closest(".list-header-row-secondary")
    const words = status.querySelector(".list-header-said")
    const widthOf = (node) => node?.getBoundingClientRect().width ?? 0
    const fit = () => {
      row?.removeAttribute("data-count-needs-room")
      // The number alone is drawn smaller: it is measured at its own size.
      delete status.dataset.countLayout
      delete status.dataset.saidSize
      if (words) {
        const isTooBig = () => words.offsetHeight > 44 || words.scrollWidth > status.clientWidth
        if (row && isTooBig()) {
          row.dataset.countNeedsRoom = ""
        }
        if (isTooBig()) {
          status.dataset.saidSize = "small"
        }
        return
      }
      const widest = Math.max(widthOf(digits), widthOf(word))
      if (row && widest > widthOf(status)) {
        row.dataset.countNeedsRoom = ""
      }
      const room = widthOf(status)
      const gap = digits ? Number.parseFloat(getComputedStyle(digits.parentElement).columnGap) : 0
      const countFits = widthOf(digits) + gap + widthOf(word) <= room
      status.dataset.countLayout = countFits ? "inline" : widest <= room ? "stacked" : "number"
      const age = countFits ? times.findIndex((node) => widthOf(node) <= room) : -1
      status.dataset.ageLayout = ["full", "time", "brief"][age] ?? "none"
    }
    fit()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit)
    for (const node of [status, digits, word, words, ...times]) {
      if (node) {
        observer?.observe(node)
      }
    }
    return () => {
      observer?.disconnect()
      row?.removeAttribute("data-count-needs-room")
    }
  }, [countLabel, said, statusRef, updatedAt])

  if (said) {
    return (
      <div ref={statusRef} className="list-header-status">
        <span aria-hidden="true" className="list-header-meta list-header-said">
          {said}
        </span>
      </div>
    )
  }

  return (
    <div ref={statusRef} className="list-header-status">
      {countLabel && (
        <span className="list-header-meta list-header-count" data-count={number}>
          <span className="list-header-count-full">
            <span className="list-header-count-number">{number}</span>{" "}
            <span className="list-header-count-word">{countLabel.slice(number.length).trim()}</span>
          </span>
        </span>
      )}
      <UpdatedLabel compact polyglot={polyglot} updatedAt={updatedAt} />
    </div>
  )
}

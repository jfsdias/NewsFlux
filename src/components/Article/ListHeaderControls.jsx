import { Button } from "@arco-design/web-react"
import classNames from "classnames"

import CustomTooltip from "@/components/ui/CustomTooltip"
import { useTimeLabels } from "@/hooks/useDateLabels"

export const ActiveButton = ({
  active,
  buttonRef,
  className,
  controls,
  expanded,
  hasPopup = "dialog",
  icon,
  plain = false,
  tooltip,
  unavailable = false,
  onClick,
}) => (
  <CustomTooltip mini content={tooltip}>
    <Button
      ref={buttonRef}
      aria-controls={controls}
      aria-disabled={unavailable || undefined}
      aria-expanded={expanded}
      aria-haspopup={hasPopup}
      aria-label={tooltip}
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
)

// Phones: a source name that does not fit its row at full size steps down a size and may take two
// lines instead of being cut to "MUNDO M…" beside the search and options buttons (useTitleWrap
// measures the row; the character count cannot tell).
export const COMPACT_TITLE_WRAP_CLASS = "list-header-name-long"

/**
 * "Updated 2 minutes ago", kept up to date without touching the list itself. The phone header
 * (`compact`) has little room between the pills and its buttons: its time is short, and gives up
 * its words as the room goes (SearchAndSortBar.css). Never cut.
 */
export const UpdatedLabel = ({ compact = false, polyglot, updatedAt }) => {
  const { generateCompactRelativeTime, generateCompactTimeAgo, generateRelativeTime } =
    useTimeLabels()

  if (!updatedAt) {
    return null
  }

  const date = new Date(updatedAt).toISOString()
  const time = compact ? generateCompactTimeAgo(date) : generateRelativeTime(date, false)
  const label = polyglot.t("article_list.updated_at", { time })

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

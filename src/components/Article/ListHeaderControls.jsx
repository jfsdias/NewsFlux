import { Button } from "@arco-design/web-react"
import classNames from "classnames"
import { useEffect, useState } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import { generateRelativeTime } from "@/utils/date"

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
  onClick,
}) => (
  <CustomTooltip mini content={tooltip}>
    <Button
      ref={buttonRef}
      aria-controls={controls}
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
      onClick={onClick}
    />
  </CustomTooltip>
)

// Phones: a source name that does not fit its row at full size steps down a size and may take two
// lines instead of being cut to "MUNDO M…" beside the search and options buttons (useTitleWrap
// measures the row; the character count cannot tell).
export const COMPACT_TITLE_WRAP_CLASS = "list-header-name-long"

// "Updated 2 minutes ago", refreshed every 30 seconds without touching the list itself.
export const UpdatedLabel = ({ polyglot, updatedAt }) => {
  const [, setTick] = useState(0)

  useEffect(() => {
    const timer = globalThis.setInterval(() => setTick((tick) => tick + 1), 30_000)
    return () => globalThis.clearInterval(timer)
  }, [])

  if (!updatedAt) {
    return null
  }

  return (
    <span className="list-header-meta list-header-updated">
      {polyglot.t("article_list.updated_at", {
        time: generateRelativeTime(new Date(updatedAt).toISOString(), false),
      })}
    </span>
  )
}

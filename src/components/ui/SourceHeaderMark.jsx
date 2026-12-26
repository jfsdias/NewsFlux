import FeedSourceMark from "@/components/ui/FeedSourceMark"
import useSourceTint from "@/hooks/useSourceTint"

import "./SourceHeaderMark.css"

/**
 * A source's mark in its own header: the one place that wears the source's colour (DESIGN.md §2.3).
 * With `onClick` it is a button, named by `label`; without, decoration.
 */
const SourceHeaderMark = ({ className, feed, label = "", onClick = null }) => {
  const tint = useSourceTint(feed)
  const look = {
    className: `source-header-mark ${className}`,
    "data-source-tint": tint ? "" : undefined,
    style: tint
      ? {
          "--source-tint": tint.tint,
          "--source-tint-light": tint.lightTint,
          "--source-tint-accent": tint.accent,
        }
      : undefined,
  }
  const mark = <FeedSourceMark feed={feed} size={28} />
  return onClick ? (
    <button {...look} aria-haspopup="dialog" aria-label={label} type="button" onClick={onClick}>
      {mark}
    </button>
  ) : (
    <span {...look} aria-hidden="true">
      {mark}
    </span>
  )
}

export default SourceHeaderMark

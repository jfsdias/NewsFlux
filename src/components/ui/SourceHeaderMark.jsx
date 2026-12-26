import FeedSourceMark from "@/components/ui/FeedSourceMark"
import useSourceTint from "@/hooks/useSourceTint"

import "./SourceHeaderMark.css"

/** A source's mark in its own header: the one place that wears the source's colour (DESIGN.md §2.3). */
const SourceHeaderMark = ({ className, feed }) => {
  const tint = useSourceTint(feed)
  return (
    <span
      aria-hidden="true"
      className={`source-header-mark ${className}`}
      data-source-tint={tint ? "" : undefined}
      style={
        tint
          ? {
              "--source-tint": tint.tint,
              "--source-tint-light": tint.lightTint,
              "--source-tint-accent": tint.accent,
            }
          : undefined
      }
    >
      <FeedSourceMark feed={feed} size={28} />
    </span>
  )
}

export default SourceHeaderMark

import { createPortal } from "react-dom"

import { HOLD_FIRE_MS, HOLD_REVEAL_MS } from "@/utils/hold-to-summarize"

import "./morning-edition.css"
import "./HoldRipple.css"

const ARC_RADIUS = 29
const ARC_LENGTH = 2 * Math.PI * ARC_RADIUS
// Room above the fingertip for the hint; nearer the top edge it goes below the finger instead.
const HINT_CLEARANCE_PX = 96

/**
 * The hold moment (design-system HoldRipple): a fingertip disc where the finger rests, three
 * rings fading outward, a progress arc that fills until the summary opens, and a "Keep holding"
 * hint. Decorative (aria-hidden): the Summarize command is the accessible path. Under reduced
 * motion there are no rings, just the arc. The place is known only once the hold is revealed.
 *
 * @param {{ hold: { phase: string, x?: number, y?: number }, hint: string, reducedMotion?: boolean }} props
 */
const HoldRipple = ({ hint, hold, reducedMotion = false }) => {
  if (hold.phase !== "revealed") {
    return null
  }
  const style = {
    "--hold-x": `${hold.x}px`,
    "--hold-y": `${hold.y}px`,
    "--hold-arc-length": ARC_LENGTH.toFixed(1),
    "--hold-arc-from": (ARC_LENGTH * (1 - HOLD_REVEAL_MS / HOLD_FIRE_MS)).toFixed(1),
    "--hold-arc-duration": `${HOLD_FIRE_MS - HOLD_REVEAL_MS}ms`,
  }
  return createPortal(
    <div
      aria-hidden="true"
      className="hold-ripple"
      data-hint-below={/** @type {number} */ (hold.y) < HINT_CLEARANCE_PX || undefined}
      data-reduced-motion={reducedMotion || undefined}
      data-testid="hold-ripple"
      style={style}
    >
      {!reducedMotion && (
        <>
          <span className="hold-ripple__ring" />
          <span className="hold-ripple__ring" />
          <span className="hold-ripple__ring" />
        </>
      )}
      <svg className="hold-ripple__arc" height="64" viewBox="0 0 64 64" width="64">
        <circle className="hold-ripple__track" cx="32" cy="32" r={ARC_RADIUS} />
        <circle
          className="hold-ripple__progress"
          cx="32"
          cy="32"
          data-testid="hold-ripple-arc"
          r={ARC_RADIUS}
          transform="rotate(-90 32 32)"
        />
      </svg>
      <span className="hold-ripple__finger" />
      <span className="hold-ripple__hint">{hint}</span>
    </div>,
    document.body,
  )
}

export default HoldRipple

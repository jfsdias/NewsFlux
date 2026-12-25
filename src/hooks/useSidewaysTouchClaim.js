import { useCallback, useEffect, useRef } from "react"

import { claimSidewaysTouches, dropsTapAfterFlick } from "@/utils/sideways-touch"

const setRef = (ref, node) => {
  if (typeof ref === "function") {
    ref(node)
  } else if (ref) {
    ref.current = node
  }
}

/**
 * A ref for an element that handles sideways drags itself (`touch-action: pan-y` or `none`): the
 * tap right after a flick over it is a tap again (see `claimSidewaysTouches`).
 *
 * It answers `null` itself instead of returning a cleanup: Arco's Trigger wraps the ref of a list
 * row in a new function on every render and ignores what the ref returns, so a cleanup would never
 * run and each render would add its own listeners. A row also renders while it is being swiped, so
 * the touch under way outlives the listeners.
 *
 * @param {object} [options]
 * @param {(target: EventTarget, touch: Touch) => boolean} [options.canClaim]
 * @param {boolean} [options.enabled]
 * @param {import("react").Ref<Element>} [options.ref] - Another ref the element must also get.
 */
const useSidewaysTouchClaim = ({ canClaim, enabled = true, ref: outerRef } = {}) => {
  const canClaimRef = useRef(canClaim)
  useEffect(() => {
    canClaimRef.current = canClaim
  }, [canClaim])

  const releaseRef = useRef(/** @type {(() => void) | null} */ (null))
  const touchRef = useRef(null)
  return useCallback(
    (node) => {
      releaseRef.current?.()
      releaseRef.current =
        node && enabled && dropsTapAfterFlick()
          ? claimSidewaysTouches(node, {
              canClaim: (target, touch) => canClaimRef.current?.(target, touch) ?? true,
              touchRef,
            })
          : null
      setRef(outerRef, node)
    },
    [enabled, outerRef],
  )
}

export default useSidewaysTouchClaim

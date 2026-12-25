import { useCallback, useEffect, useRef } from "react"

import { claimSidewaysTouches } from "@/utils/sideways-touch"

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

  return useCallback(
    (node) => {
      setRef(outerRef, node)
      const release =
        node && enabled
          ? claimSidewaysTouches(node, {
              canClaim: (target, touch) => canClaimRef.current?.(target, touch) ?? true,
            })
          : null
      return () => {
        release?.()
        setRef(outerRef, null)
      }
    },
    [enabled, outerRef],
  )
}

export default useSidewaysTouchClaim

import { Tooltip } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { forwardRef, useEffect, useRef, useState } from "react"

import { canPreciselyHoverState } from "@/hooks/useScreenWidth"

import "./CustomTooltip.css"

/** @type {import("react").ForwardRefExoticComponent<import("react").PropsWithChildren<import("@arco-design/web-react").TooltipProps> & import("react").RefAttributes<import("@arco-design/web-react/es/Tooltip").TooltipHandle>>} */
const CustomTooltip = forwardRef(({ className, disabled, triggerProps, ...props }, ref) => {
  const canPreciselyHover = useStore(canPreciselyHoverState)
  const [isOpen, setIsOpen] = useState(false)
  const isMouseOver = useRef(false)

  // Arco closes a hint when the mouse leaves, but only once the hint is drawn. A mouse that left
  // between the two would leave it open for good, over the next button.
  useEffect(() => {
    if (isOpen && !isMouseOver.current) {
      setIsOpen(false)
    }
  }, [isOpen])

  return (
    <Tooltip
      ref={ref}
      className={classNames("custom-tooltip", className)}
      disabled={disabled || !canPreciselyHover}
      popupVisible={isOpen}
      triggerProps={
        // The trigger takes both, although Arco's types leave them out.
        /** @type {object} */ ({
          ...triggerProps,
          onMouseEnter: () => (isMouseOver.current = true),
          onMouseLeave: () => (isMouseOver.current = false),
        })
      }
      onVisibleChange={setIsOpen}
      {...props}
    />
  )
})
CustomTooltip.displayName = "CustomTooltip"

export default CustomTooltip

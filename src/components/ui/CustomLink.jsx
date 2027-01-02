import { forwardRef, useState } from "react"
import { Link } from "react-router"

/**
 * @param {{ url: string, text: import("react").ReactNode, onMouseEnter?: (event: Object) => void,
 *   onMouseLeave?: (event: Object) => void }} props
 * @param {import("react").ForwardedRef<HTMLAnchorElement>} ref
 */
function CustomLinkBase(
  {
    url,
    text,
    onMouseEnter = (e) => e.target.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true })),
    onMouseLeave = (e) => e.target.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true })),
  },
  ref,
) {
  const [isHovering, setIsHovering] = useState(false)

  const handleMouseEnter = (e) => {
    setIsHovering(true)
    onMouseEnter(e)
  }

  const handleMouseLeave = (e) => {
    setIsHovering(false)
    onMouseLeave(e)
  }

  return (
    <Link
      ref={ref}
      to={url}
      style={{
        color: "inherit",
        textDecoration: isHovering ? "underline" : "none",
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {text}
    </Link>
  )
}

const CustomLink = forwardRef(CustomLinkBase)

export default CustomLink

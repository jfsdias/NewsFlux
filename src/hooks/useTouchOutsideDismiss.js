import { useEffect } from "react"

const MENU_SELECTOR = ".arco-dropdown-menu"

/**
 * Closes an open menu as soon as a finger lands outside it, and spends that touch on closing: the
 * story, button or swipe underneath does not react, as with the system's own menus.
 *
 * Arco closes a popup on `mousedown`, which a phone only makes up after a completed tap. So a drag
 * left the menu open, a tap that closed it also opened the story under the finger, and a tap on the
 * button that had opened it closed and reopened it.
 */
const useTouchOutsideDismiss = (visible, onDismiss) => {
  useEffect(() => {
    if (!visible) {
      return
    }

    const handlePointerDown = (event) => {
      if (event.pointerType === "mouse" || event.target.closest?.(MENU_SELECTOR)) {
        return
      }

      event.stopPropagation()
      swallowTapClick()
      onDismiss()
    }

    document.addEventListener("pointerdown", handlePointerDown, true)
    return () => document.removeEventListener("pointerdown", handlePointerDown, true)
  }, [onDismiss, visible])
}

// The click arrives after the menu is gone, so it outlives the effect above. The next touch drops
// it, so a drag (which ends without a click) leaves nothing behind.
const swallowTapClick = () => {
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }

  document.addEventListener(
    "click",
    (event) => {
      event.preventDefault()
      event.stopPropagation()
      controller.abort()
    },
    options,
  )
  document.addEventListener("pointerdown", () => controller.abort(), options)
}

export default useTouchOutsideDismiss

/** The phone's bars follow the page: light or dark icons, and its colour behind the buttons. */
import { callNative } from "./bridge"

// The build writes #000 for #000000; the phone reads only the long form.
const longHex = (color) => {
  const hex = color.trim().toLowerCase()
  if (/^#[\da-f]{3}$/.test(hex)) {
    return hex.replaceAll(/[\da-f]/g, "$&$&")
  }
  return /^#[\da-f]{6}$/.test(hex) ? hex : ""
}

const followPage = () => {
  const page = document.documentElement
  let sent = ""
  // Both are kept by useTheme, which knows the page, the reading theme and the photo viewer.
  const update = () => {
    const dark = page.dataset.statusScrim !== "on"
    const background = longHex(page.style.getPropertyValue("--app-status-bar-background"))
    const next = `${dark} ${background}`
    if (next !== sent) {
      sent = next
      void callNative("setAppearance", background ? { dark, background } : { dark })
    }
  }
  new MutationObserver(update).observe(page, { attributeFilter: ["data-status-scrim", "style"] })
  update()
}

export default followPage

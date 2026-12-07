import { useStore } from "@nanostores/react"
import { useEffect } from "react"

import { articleFontFamilyState } from "@/store/settingsState"

const LXGW_FONT_FAMILY = "'LXGW WenKai Screen', sans-serif"
const LXGW_STYLESHEET_ID = "lxgw-wenkai-stylesheet"
// Pinned version with Subresource Integrity: a changed or compromised CDN file is refused, and the
// font falls back. To upgrade, bump the version and the sha256 of that exact result.css together.
const LXGW_STYLESHEET_URL =
  "https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-web@1.530.0/lxgwwenkaiscreen/result.css"
const LXGW_STYLESHEET_INTEGRITY = "sha256-/ByQHUllQTtLRDFSsRjiU9zUbzFZwB93pFHwLB1HmM4="

const useArticleFontStylesheet = () => {
  const fontFamily = useStore(articleFontFamilyState)

  useEffect(() => {
    if (fontFamily !== LXGW_FONT_FAMILY || document.querySelector(`#${LXGW_STYLESHEET_ID}`)) {
      return
    }

    const stylesheet = document.createElement("link")
    stylesheet.id = LXGW_STYLESHEET_ID
    stylesheet.rel = "stylesheet"
    stylesheet.crossOrigin = "anonymous"
    stylesheet.integrity = LXGW_STYLESHEET_INTEGRITY
    stylesheet.href = LXGW_STYLESHEET_URL
    document.head.append(stylesheet)
  }, [fontFamily])
}

export default useArticleFontStylesheet

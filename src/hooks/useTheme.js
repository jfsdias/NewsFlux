import { useStore } from "@nanostores/react"
import { useEffect, useLayoutEffect, useState } from "react"

import { isPhotoSliderVisibleState } from "@/hooks/usePhotoSlider"
import useScreenWidth from "@/hooks/useScreenWidth"
import { activeContentState } from "@/store/contentState"
import { settingsState } from "@/store/settingsState"
import { applyColor } from "@/utils/colors"
import { selectStore } from "@/utils/nanostores"
import { getReaderTheme } from "@/utils/reader-themes"
import { isFullWidthArticleListLayout } from "@/utils/settings-options"

const hasActiveArticleState = selectStore(activeContentState, Boolean)

export const useDarkMode = (themeMode) => {
  const [isSystemDark, setIsSystemDark] = useState(
    globalThis.matchMedia("(prefers-color-scheme: dark)").matches,
  )

  useEffect(() => {
    const mediaQuery = globalThis.matchMedia("(prefers-color-scheme: dark)")
    const updateSystemDarkMode = (event) => setIsSystemDark(event.matches)

    mediaQuery.addEventListener("change", updateSystemDarkMode)

    // Remove the system theme listener when the component unmounts.
    return () => mediaQuery.removeEventListener("change", updateSystemDarkMode)
  }, [])

  return themeMode === "system" ? isSystemDark : themeMode === "dark"
}

const useTheme = () => {
  const { articleListLayout, pureBlack, readerTheme, themeColor, themeMode } = useStore(
    settingsState,
    {
      keys: ["articleListLayout", "pureBlack", "readerTheme", "themeColor", "themeMode"],
    },
  )
  const hasActiveArticle = useStore(hasActiveArticleState)
  const isPhotoSliderVisible = useStore(isPhotoSliderVisibleState)
  const { isBelowMedium } = useScreenWidth()
  const isDetailLayerActive =
    hasActiveArticle && (isBelowMedium || isFullWidthArticleListLayout(articleListLayout))
  const isDarkMode = useDarkMode(themeMode)

  useLayoutEffect(() => {
    const applyColorScheme = (isDarkMode) => {
      const themeMode = isDarkMode ? "dark" : "light"
      document.body.setAttribute("arco-theme", themeMode)
      document.documentElement.toggleAttribute("data-pure-black", pureBlack && isDarkMode)
      document.body.style.colorScheme = themeMode

      const bodyStyle = getComputedStyle(document.body)
      const shellBackground = bodyStyle.getPropertyValue("--nf-canvas").trim()
      if (shellBackground) {
        document.documentElement.style.setProperty("--app-shell-background", shellBackground)
      }

      // An open article paints the reader theme (when one is chosen) under the status bar.
      const readerPalette = isDetailLayerActive ? getReaderTheme(readerTheme) : null
      const pageBackground = isDetailLayerActive
        ? (pureBlack && isDarkMode && readerPalette?.isDark
            ? shellBackground
            : readerPalette?.background) ||
          bodyStyle.getPropertyValue("--nf-surface-content").trim() ||
          shellBackground
        : shellBackground
      const statusBarBackground =
        (isPhotoSliderVisible && bodyStyle.getPropertyValue("--app-lightbox-background").trim()) ||
        pageBackground
      if (statusBarBackground) {
        document.documentElement.style.setProperty(
          "--app-status-bar-background",
          statusBarBackground,
        )
        for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
          meta.setAttribute("content", pureBlack && isDarkMode ? "#000000" : statusBarBackground)
        }
      }

      // The status bar is always translucent (white glyphs); a light page under it gets a scrim.
      const isDarkUnderStatusBar = isPhotoSliderVisible || (readerPalette?.isDark ?? isDarkMode)
      document
        .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
        ?.setAttribute("content", "black-translucent")
      document.documentElement.dataset.statusScrim = isDarkUnderStatusBar ? "off" : "on"
    }

    applyColor(themeColor, isDarkMode)
    applyColorScheme(isDarkMode)
  }, [isDetailLayerActive, isPhotoSliderVisible, isDarkMode, pureBlack, readerTheme, themeColor])
}

export default useTheme

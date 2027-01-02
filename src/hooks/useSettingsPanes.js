import { useStore } from "@nanostores/react"

import { isTwoPaneWidthState } from "@/hooks/useScreenWidth"
import useWindowClass from "@/hooks/useWindowClass"
import bookFoldState from "@/store/bookFoldState"

/**
 * How Settings fills the window.
 * - `isPaged`: the whole screen. Every window under the desktop width; the desktop keeps its
 *   dialog frame.
 * - `isTwoPane`: the list stays beside the open page: on the open book, from 820px up, and on
 *   desktop.
 * - `bookPage`: the fold of the open book, or null. The list takes the left page and the open
 *   category the right one.
 */
const useSettingsPanes = () => {
  const { isDesktop, isMedium } = useWindowClass()
  const bookFold = useStore(bookFoldState)
  const isTwoPaneWidth = useStore(isTwoPaneWidthState)
  const bookPage = isMedium && bookFold ? bookFold : null

  return {
    bookPage,
    isPaged: !isDesktop,
    isTwoPane: isDesktop || (isMedium && (Boolean(bookPage) || isTwoPaneWidth)),
  }
}

export default useSettingsPanes

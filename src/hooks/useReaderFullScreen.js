import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { readerFullScreenOfferedState, readerFullScreenState } from "@/store/splitViewState"

/** The reader's Full screen button on the open book (see useReaderPanes). */
const useReaderFullScreen = () => {
  const { polyglot } = useStore(polyglotState)
  const isOffered = useStore(readerFullScreenOfferedState)
  const isFullScreen = useStore(readerFullScreenState)

  return {
    isFullScreen,
    isOffered,
    // Names what a tap does, like the icon.
    label: polyglot.t(isFullScreen ? "reader_chrome.split_view" : "reader_chrome.full_screen"),
    onToggle: () => readerFullScreenState.set(!isFullScreen),
  }
}

export default useReaderFullScreen

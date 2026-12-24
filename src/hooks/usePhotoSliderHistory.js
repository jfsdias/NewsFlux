import { useEffect } from "react"

const PHOTO_HISTORY_KEY = "nfPhotoViewer"
const isOnPhotoEntry = () => Boolean(globalThis.history?.state?.[PHOTO_HISTORY_KEY])

/**
 * Back closes the full-screen photo first, and the story stays. While it is open the viewer has a
 * history entry of its own: the story's address and router state, marked, pushed outside the router
 * so nothing navigates.
 *
 * With the viewer closed nobody stays on that entry. Closing it in any other way, a reload with a
 * photo open and Forward all lead there, and one step back leaves it.
 */
const usePhotoSliderHistory = ({
  isPhotoSliderVisible,
  photoSliderSessionId,
  requestPhotoSliderClose,
}) => {
  useEffect(() => {
    const { history } = globalThis
    if (!history) {
      return
    }

    if (isPhotoSliderVisible && !isOnPhotoEntry()) {
      // One past the story's own index, as a push through the router would number it.
      const index = Number.isInteger(history.state?.idx) ? history.state.idx + 1 : undefined
      history.pushState({ ...history.state, idx: index, [PHOTO_HISTORY_KEY]: true }, "")
    }

    const followHistory = () => {
      if (isPhotoSliderVisible && !isOnPhotoEntry()) {
        requestPhotoSliderClose()
      } else if (!isPhotoSliderVisible && isOnPhotoEntry()) {
        history.back()
      }
    }
    followHistory()
    globalThis.addEventListener("popstate", followHistory)
    return () => globalThis.removeEventListener("popstate", followHistory)
    // Every opening needs its entry, also one that starts before the last has finished closing: the
    // viewer counts as visible all along then, and only the session tells them apart.
  }, [isPhotoSliderVisible, photoSliderSessionId, requestPhotoSliderClose])
}

export default usePhotoSliderHistory

import { useEffect } from "react"

/**
 * Keeps the screen on while `active` is true, where the browser allows it. The system drops the
 * lock whenever the page is hidden, and may refuse it (low battery); neither is an error to show.
 *
 * @param {boolean} active
 */
const useScreenWakeLock = (active) => {
  useEffect(() => {
    if (!active || !globalThis.navigator?.wakeLock) {
      return
    }
    let released = false
    let sentinel = /** @type {WakeLockSentinel | null} */ (null)
    const request = async () => {
      try {
        const granted = await globalThis.navigator.wakeLock.request("screen")
        if (released) {
          await granted.release()
        } else {
          sentinel = granted
        }
      } catch {
        // Refused: the screen dims as usual.
      }
    }
    void request()
    return () => {
      released = true
      sentinel?.release().catch(() => {})
    }
  }, [active])
}

export default useScreenWakeLock

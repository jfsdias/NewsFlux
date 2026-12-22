import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import { fetchReadingAffinity } from "@/apis/reading-signals"
import { authState } from "@/store/authState"
import { lastReadingAffinityState, learnFromReadingState } from "@/store/readingSignalsState"
import { getAuthSessionKey } from "@/utils/auth"

const readLast = (select) => {
  const last = lastReadingAffinityState.get()
  return last.sessionKey === getAuthSessionKey(authState.get()) ? select(last.payload) : null
}

// One GET of the affinity payload per page, only while learning from reading is on. `select` is the
// pure selector that turns the payload into the caller's view model. Off, loading or failed -> null,
// so callers show nothing and change no layout. A failure here never blocks the page.
//
// `startFromLast` shows the last answer of this session (from any page) until the new one arrives, and
// keeps it if the request fails: controls that depend on it are there on the first paint instead of
// pushing the content down under the reader's finger.
const useReadingAffinity = (active, select, { startFromLast = false } = {}) => {
  const learning = useStore(learnFromReadingState)
  const wanted = active && learning
  const [value, setValue] = useState(() => (wanted && startFromLast ? readLast(select) : null))
  useEffect(() => {
    if (!wanted) {
      return
    }
    const controller = new AbortController()
    const load = async () => {
      try {
        const sessionKey = getAuthSessionKey(authState.get())
        const previous = lastReadingAffinityState.get()
        const payload = await fetchReadingAffinity({ signal: controller.signal })
        if (!controller.signal.aborted) {
          if (lastReadingAffinityState.get() === previous) {
            lastReadingAffinityState.set({ sessionKey, payload })
          }
          setValue(select(payload))
        }
      } catch {
        if (!controller.signal.aborted && !startFromLast) {
          setValue(null)
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [wanted, select, startFromLast])
  return wanted ? value : null
}

export default useReadingAffinity

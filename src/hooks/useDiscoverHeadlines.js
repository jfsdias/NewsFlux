import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useRef, useState } from "react"

import { authState } from "@/store/authState"
import { getDiscoverHeadlines } from "@/utils/discover-api"

// What was last shown per region, topic and editions, so going back to a topic shows it at once.
// The sidecar caches upstream for 30 minutes; this only spares a round trip while the page is open.
const shown = new Map()
const REUSE_MS = 5 * 60 * 1000
/** @type {{ status: string, data: Object | null, error: { reason?: string } | null, key: string | null }} */
const initialState = { status: "loading", data: null, error: null, key: null }

const keyOf = ({ region, topic, editions }) => `${region}:${topic}:${editions.join(",")}`

/**
 * Headlines for one region and topic: { status: "loading" | "ready" | "error", data, error,
 * reload }. `data` is { items, fetchedAt, stale } and stays on screen while a reload runs.
 */
const useDiscoverHeadlines = ({ region, topic, editions }) => {
  const auth = useStore(authState)
  const key = keyOf({ region, topic, editions })
  const [state, setState] = useState(initialState)
  const [generation, setGeneration] = useState(0)
  const forced = useRef(false)

  useEffect(() => {
    const cached = shown.get(key)
    if (!forced.current && cached && Date.now() - cached.at < REUSE_MS) {
      setState({ status: "ready", data: cached.data, error: null, key })
      return
    }
    forced.current = false
    const controller = new AbortController()
    // A reload keeps the same topic's headlines on screen; a new topic starts from the skeleton.
    setState((previous) => ({
      status: "loading",
      data: previous.key === key ? previous.data : null,
      error: null,
      key,
    }))
    const load = async () => {
      try {
        const data = await getDiscoverHeadlines(
          { region, topic, editions },
          { auth, signal: controller.signal },
        )
        shown.set(key, { at: Date.now(), data })
        setState({ status: "ready", data, error: null, key })
      } catch (error) {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: null, error, key })
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [auth, editions, generation, key, region, topic])

  const reload = useCallback(() => {
    forced.current = true
    setGeneration((value) => value + 1)
  }, [])

  // Until the effect catches up with a new region or topic, show what is cached for it, or nothing:
  // never the previous topic's headlines under the new topic's chip.
  if (state.key !== key) {
    const cached = shown.get(key)
    return cached
      ? { status: "ready", data: cached.data, error: null, reload }
      : { ...initialState, reload }
  }
  return { ...state, reload }
}

export default useDiscoverHeadlines

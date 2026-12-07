import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import { fetchReadingAffinity } from "@/apis/reading-signals"
import { learnFromReadingState } from "@/store/readingSignalsState"
import { learnedAffinityByFeed } from "@/utils/reading-affinity"

// The reader's learned source affinity for the Home score: a Map keyed by feed id, or null while
// learning from reading is off, the data is not loaded yet or the service is unavailable. Home
// ranks without it in all those cases, so a failure here never blocks Essentials.
const useHomeLearnedAffinity = (active) => {
  const learning = useStore(learnFromReadingState)
  const [affinity, setAffinity] = useState(null)
  const wanted = active && learning
  useEffect(() => {
    if (!wanted) {
      return
    }
    const controller = new AbortController()
    const load = async () => {
      try {
        const payload = await fetchReadingAffinity({ signal: controller.signal })
        if (!controller.signal.aborted) {
          setAffinity(learnedAffinityByFeed(payload))
        }
      } catch {
        if (!controller.signal.aborted) {
          setAffinity(null)
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [wanted])
  return wanted ? affinity : null
}

export default useHomeLearnedAffinity

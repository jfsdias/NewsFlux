import useReadingAffinity from "@/hooks/useReadingAffinity"
import { learnedAffinityByFeed } from "@/utils/reading-affinity"

// The reader's learned source affinity for the Home score: a Map keyed by feed id, or null while
// learning from reading is off, the data is not loaded yet or the service is unavailable. Home
// ranks without it in all those cases, so a failure here never blocks Essentials.
const useHomeLearnedAffinity = (active) => useReadingAffinity(active, learnedAffinityByFeed)

export default useHomeLearnedAffinity

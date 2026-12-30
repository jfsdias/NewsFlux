import { filteredEntriesState, standsOutState } from "@/store/contentState"
import { createEssentialsSnapshot } from "@/utils/home-composition"

/** Essentials ranks news only, also when the reader keeps the rest in place with a label. */
const snapshotEssentials = ({
  entries = filteredEntriesState.get(),
  now = Date.now(),
  readEntries,
}) => {
  const standsOut = standsOutState.get()
  return createEssentialsSnapshot({
    entries: entries.filter((entry) => standsOut(entry)),
    now,
    readEntries: readEntries.filter((entry) => standsOut(entry)),
  })
}

export default snapshotEssentials

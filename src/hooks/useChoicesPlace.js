import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { choicesSyncState } from "@/store/choicesSyncState"

/** Where a choice is kept, said after the sentence about it: it depends on the sharing (ADR 0006). */
const useChoicesPlace = () => {
  const { polyglot } = useStore(polyglotState)
  const { isOn } = useStore(choicesSyncState)
  return polyglot.t(isOn ? "choices.kept_everywhere" : "choices.kept_here")
}

export default useChoicesPlace

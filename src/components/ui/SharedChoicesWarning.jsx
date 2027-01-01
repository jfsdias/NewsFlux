import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { choicesSyncState } from "@/store/choicesSyncState"

/**
 * Said in a confirmation when the other devices change too. It follows the sharing while the dialog
 * is open: what counts is how things are when the reader answers.
 */
const SharedChoicesWarning = ({ phrase }) => {
  const { polyglot } = useStore(polyglotState)
  const { isOn } = useStore(choicesSyncState)
  return isOn ? <p>{polyglot.t(phrase)}</p> : null
}

export default SharedChoicesWarning

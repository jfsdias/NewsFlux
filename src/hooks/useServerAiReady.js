import { useStore } from "@nanostores/react"

import { authState } from "@/store/authState"
import { readerAddressState } from "@/store/nativeAppState"
import { isServerAiReady } from "@/utils/ai-summaries-tab"

/**
 * Whether the NewsFlux server can write now. Follows the session and, in the phone app, the address
 * the reader may type while a story or a Settings page is open.
 */
const useServerAiReady = () => {
  // eslint-disable-next-line react-compiler/react-compiler -- The rule reads the address by itself: remembered by session alone, it would miss a new address.
  "use no memo"

  const auth = useStore(authState)
  useStore(readerAddressState)
  return isServerAiReady(auth)
}

export default useServerAiReady

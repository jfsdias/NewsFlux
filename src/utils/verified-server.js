// The app opens at once on the server that the last visit verified, instead of behind a question to
// it: the frame shows, the first lists are on their way, and the server is asked again meanwhile.
import { authState } from "@/store/authState"
import { commitIdentityData, dataState, setVerifiedServer } from "@/store/dataState"
import isValidAuth, { getAuthSessionKey, isLegacyPasswordAuth } from "@/utils/auth"
import { checkMinifluxCompatibility } from "@/utils/miniflux-compatibility"
import { beginOpening } from "@/utils/offline/opening"
import { mayHaveWaitingChanges } from "@/utils/offline/waiting-hint"
import { forgetSession, recallSession, rememberSession } from "@/utils/session-memory"
import { resetSessionData } from "@/utils/session-state"

const askAgain = async (auth, authSessionKey) => {
  const checking = checkMinifluxCompatibility(auth)
  beginOpening(checking)
  let result
  try {
    result = await checking
  } catch {
    // No connection, an error of the server, or a key it does not take any more: the lists meet the
    // same and say so, or lead to the sign-in.
    return
  }
  if (getAuthSessionKey(authState.get()) !== authSessionKey) {
    return
  }
  if (result.status === "supported") {
    rememberSession(auth, { version: result.version })
    setVerifiedServer({ authSessionKey, version: result.version })
    return
  }
  // Not a server the app knows, or one that is only starting up. What is on the screen stays; the
  // next opening asks before it shows anything.
  forgetSession()
  if (result.status === "unsupported") {
    // Too old by now: RouterProtect asks once more and says it.
    resetSessionData()
  }
}

/**
 * To be called before the first screen. Does nothing without such a server, and when an earlier
 * visit left changes waiting: they go before the first lists (sendChangesBeforeOpening).
 */
export const openOnVerifiedServer = () => {
  const auth = authState.get()
  if (
    dataState.get().version ||
    !isValidAuth(auth) ||
    isLegacyPasswordAuth(auth) ||
    mayHaveWaitingChanges()
  ) {
    return
  }
  const { user, version } = recallSession(auth)
  if (!version) {
    return
  }
  const authSessionKey = getAuthSessionKey(auth)
  setVerifiedServer({ authSessionKey, version })
  if (user) {
    // Home and the choices kept for each account need to know whose they are. The server is still
    // asked for the rest (app-data-coordinator.js).
    commitIdentityData({ ...user, isRemembered: true })
  }
  void askAgain(auth, authSessionKey)
}

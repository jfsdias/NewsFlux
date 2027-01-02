import { callNative } from "@/platform/bridge"
import { authState } from "@/store/authState"
import { clearAllReadingContinuity } from "@/store/readingContinuityState"
import { clearLocalReadingSignals } from "@/store/readingSignalsState"
import { removeSharedPlaces } from "@/store/sharedPlacesState"
import { logoutWithKeyRevocation } from "@/utils/auth-apikey"
import { clearSession } from "@/utils/session-state"

// An explicit sign-out also removes what this device kept about the account's reading: scroll
// positions (reading continuity) and the unsent reading-signal buffer.
const clearSignedOutSession = () => {
  clearSession()
  // The native record is erased only for a Logout tap, including after the key was refused.
  void callNative("clearSession", { logout: true })
  clearAllReadingContinuity()
  removeSharedPlaces()
  clearLocalReadingSignals()
}

// Ends the session without the explicit sign-out's local clean-up (the server is too old, for
// example), but still revokes this installation's key first.
export const endSessionRevokingKey = (options = {}) =>
  logoutWithKeyRevocation({ auth: authState.get(), onClearSession: clearSession, ...options })

export const logoutSession = (options = {}) =>
  logoutWithKeyRevocation({
    auth: authState.get(),
    onClearSession: clearSignedOutSession,
    ...options,
  })

export {
  clearSession,
  endRefusedSession,
  resetSessionData,
  startSession,
} from "@/utils/session-state"

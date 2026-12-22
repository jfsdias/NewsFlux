import { authState } from "@/store/authState"
import { clearAllReadingContinuity } from "@/store/readingContinuityState"
import { clearLocalReadingSignals } from "@/store/readingSignalsState"
import { logoutWithKeyRevocation } from "@/utils/auth-apikey"
import { clearNotificationSaves } from "@/utils/notification-saves"
import { clearSession } from "@/utils/session-state"

// An explicit sign-out also removes what this device kept about the account's reading: scroll
// positions (reading continuity), the unsent reading-signal buffer and unsent notification saves.
const clearSignedOutSession = () => {
  clearSession()
  clearAllReadingContinuity()
  clearLocalReadingSignals()
  void clearNotificationSaves()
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

export { clearSession, resetSessionData, startSession } from "@/utils/session-state"

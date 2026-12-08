import { authState, normalizeAuthValue, resetAuth, setAuth } from "@/store/authState"
import { resetContent } from "@/store/contentState"
import { commitIdentityData, resetData, setVerifiedServer } from "@/store/dataState"
import { resetFeedIcons } from "@/store/feedIconsState"
import { clearAllReadingContinuity } from "@/store/readingContinuityState"
import { clearLocalReadingSignals } from "@/store/readingSignalsState"
import { getAuthSessionKey } from "@/utils/auth"
import { logoutWithKeyRevocation } from "@/utils/auth-apikey"
import { clearOfflineData } from "@/utils/offline-reading"
import { rememberStaleApiKey } from "@/utils/stale-api-keys"

export const resetSessionData = () => {
  resetContent()
  resetData()
  resetFeedIcons()
}

// Logging out, or losing the session, also removes the articles saved for offline reading. The
// session's own API key id is remembered first, so the next password sign-in can delete the key
// when nothing revoked it (a sign-out forgets it again once its revocation succeeded).
export const clearSession = () => {
  rememberStaleApiKey(authState.get())
  resetAuth()
  resetSessionData()
  void clearOfflineData()
}

export const startSession = (auth, serverVersion, currentUser) => {
  const normalizedAuth = normalizeAuthValue(auth)
  setAuth(normalizedAuth)
  resetSessionData()
  if (currentUser) {
    commitIdentityData(currentUser)
  }
  if (serverVersion) {
    setVerifiedServer({
      authSessionKey: getAuthSessionKey(normalizedAuth),
      version: serverVersion,
    })
  }
}

// An explicit sign-out also removes what this device kept about the account's reading: scroll
// positions (reading continuity) and the unsent reading-signal buffer.
const clearSignedOutSession = () => {
  clearSession()
  clearAllReadingContinuity()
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

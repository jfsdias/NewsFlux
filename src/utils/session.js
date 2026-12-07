import { authState, normalizeAuthValue, resetAuth, setAuth } from "@/store/authState"
import { resetContent } from "@/store/contentState"
import { commitIdentityData, resetData, setVerifiedServer } from "@/store/dataState"
import { resetFeedIcons } from "@/store/feedIconsState"
import { clearAllReadingContinuity } from "@/store/readingContinuityState"
import { clearLocalReadingSignals } from "@/store/readingSignalsState"
import { getAuthSessionKey } from "@/utils/auth"
import { logoutWithKeyRevocation } from "@/utils/auth-apikey"
import { clearOfflineData } from "@/utils/offline-reading"

export const resetSessionData = () => {
  resetContent()
  resetData()
  resetFeedIcons()
}

// Logging out, or losing the session, also removes the articles saved for offline reading.
export const clearSession = () => {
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

export const logoutSession = (options = {}) =>
  logoutWithKeyRevocation({
    auth: authState.get(),
    onClearSession: clearSignedOutSession,
    ...options,
  })

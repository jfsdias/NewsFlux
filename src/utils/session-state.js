import { authState, normalizeAuthValue, resetAuth, setAuth } from "@/store/authState"
import { resetContent } from "@/store/contentState"
import { commitIdentityData, resetData, setVerifiedServer } from "@/store/dataState"
import { resetFeedIcons } from "@/store/feedIconsState"
import { getAuthSessionKey } from "@/utils/auth"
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

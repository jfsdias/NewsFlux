import { authState, normalizeAuthValue, resetAuth, setAuth } from "@/store/authState"
import { resetContent } from "@/store/contentState"
import { commitIdentityData, resetData, setVerifiedServer } from "@/store/dataState"
import { resetFeedIcons } from "@/store/feedIconsState"
import { sourceLookState } from "@/store/sourceLookState"
import { getAuthSessionKey } from "@/utils/auth"
import { clearPanoramaCache } from "@/utils/home-panorama-cache"
import { clearNotificationSaves } from "@/utils/notification-saves"
import { endOpening } from "@/utils/offline/opening"
import { clearOfflineData } from "@/utils/offline-reading"
import { forgetSession, rememberSession } from "@/utils/session-memory"
import { rememberStaleApiKey } from "@/utils/stale-api-keys"

export const resetSessionData = () => {
  resetContent()
  resetData()
  resetFeedIcons()
  sourceLookState.set(null)
}

// Logging out, or losing the session, also removes the articles saved for offline reading, the
// saves still waiting from notifications and the panorama band's headline rows, which must not
// reach the next account. The session's own API key id is remembered first, so the next password
// sign-in can delete the key when nothing revoked it (a sign-out forgets it again once its
// revocation succeeded).
export const clearSession = () => {
  rememberStaleApiKey(authState.get())
  resetAuth()
  forgetSession()
  resetSessionData()
  endOpening()
  void clearOfflineData()
  void clearNotificationSaves()
  clearPanoramaCache()
}

export const startSession = (auth, serverVersion, currentUser) => {
  // A save tapped while signed out was meant for the previous account.
  void clearNotificationSaves()
  const normalizedAuth = normalizeAuthValue(auth)
  setAuth(normalizedAuth)
  resetSessionData()
  if (currentUser) {
    commitIdentityData(currentUser)
  }
  if (serverVersion) {
    rememberSession(normalizedAuth, { version: serverVersion, user: currentUser })
    setVerifiedServer({
      authSessionKey: getAuthSessionKey(normalizedAuth),
      version: serverVersion,
    })
  }
}

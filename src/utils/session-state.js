import { authState, normalizeAuthValue, resetAuth, setAuth } from "@/store/authState"
import { resetContent } from "@/store/contentState"
import { commitIdentityData, resetData, setVerifiedServer } from "@/store/dataState"
import { resetFeedIcons } from "@/store/feedIconsState"
import { sourceLookState } from "@/store/sourceLookState"
import isValidAuth, { getAuthSessionKey } from "@/utils/auth"
import { clearPanoramaCache } from "@/utils/home-panorama-cache"
import { clearNotificationSaves } from "@/utils/notification-saves"
import { endOpening } from "@/utils/offline/opening"
import { clearOfflineData, keepWaitingChanges } from "@/utils/offline-reading"
import { forgetSession, rememberSession } from "@/utils/session-memory"
import { rememberStaleApiKey } from "@/utils/stale-api-keys"
import { tabPlaces } from "@/utils/tab-place"

export const resetSessionData = () => {
  tabPlaces.forget()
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
const endSession = (endOfflineCopy) => {
  rememberStaleApiKey(authState.get())
  resetAuth()
  forgetSession()
  resetSessionData()
  endOpening()
  void endOfflineCopy()
  void clearNotificationSaves()
  clearPanoramaCache()
}

export const clearSession = () => endSession(clearOfflineData)

let isRefused = false

// Whether the session that is ending now was refused by the server (see endRefusedSession).
export const isSessionRefused = () => isRefused

// The server no longer takes the key. That is not a sign-out the reader asked for: what waits to be
// sent stays, for the next sign-in on this server.
export const endRefusedSession = () => {
  const auth = authState.get()
  // Already ended, for example by the request that met the refusal first.
  if (!isValidAuth(auth)) {
    return
  }
  isRefused = true
  try {
    endSession(() =>
      keepWaitingChanges({ sessionKey: getAuthSessionKey(auth), server: auth.server }),
    )
  } finally {
    isRefused = false
  }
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

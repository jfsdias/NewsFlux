import { callNative, nativeBridge } from "@/platform/bridge"
import { isNative } from "@/platform/runtime"
// Offline reading entry points used by the API layer and the app shell. Everything that touches
// IndexedDB or Cache Storage lives in ./offline/browser-runtime.js, loaded only when it is first needed.
import {
  clearServedOffline,
  markServerReachable,
  markServerUnreachable,
  offlineState,
  resetOfflineState,
} from "@/store/offlineState"
import { getSettings } from "@/store/settingsState"
import scheduleWhenIdle from "@/utils/idle-callback"
import { isLeavingBefore, trackChange } from "@/utils/offline/change-tracking"
import { endOpening, isSilentOpening, OPENING_LIMIT_MS } from "@/utils/offline/opening"
import { isLeftUnanswered, isServerThere, noteSlowConnection } from "@/utils/offline/server-silence"
import { mayHaveWaitingChanges, rememberWaitingChanges } from "@/utils/offline/waiting-hint"
import { isNetworkUnavailableError } from "@/utils/safe-request-error"

let runtimePromise = null

export const loadOfflineRuntime = () => {
  runtimePromise ??= import("./offline/browser-runtime")
    .then(({ default: createRuntime }) => createRuntime(getWaitingChanges))
    .catch((error) => {
      runtimePromise = null
      throw error
    })
  return runtimePromise
}

export const isBrowserOffline = () => globalThis.navigator?.onLine === false

// The bundled shell can start offline without a controlling service worker.
export const canKeepOfflineCopy = () =>
  getSettings("offlineArticleLimit") > 0 &&
  Boolean(
    (isNative || globalThis.navigator?.serviceWorker?.controller) &&
    globalThis.indexedDB &&
    globalThis.caches &&
    globalThis.crypto?.subtle,
  )

// Runs `read` against the offline copy. Undefined when there is no copy for this account; an error
// that says the item is not saved offline is passed on.
const readOffline = async (read) => {
  try {
    return await read(await loadOfflineRuntime())
  } catch (error) {
    if (error?.category === "offline") {
      throw error
    }
    return
  }
}

const serveOffline = async (read, networkError) => {
  let result
  try {
    result = await readOffline(read)
  } catch (error) {
    markServerUnreachable()
    throw error
  }
  if (result === undefined) {
    throw networkError
  }
  markServerUnreachable({ servedOffline: true })
  return result
}

// How long the server still has to answer, once it is known to be away, before the copy does.
const AWAY_LIMIT_MS = 1000

const isWithoutAnswer = (request) =>
  isLeftUnanswered(request, offlineState.get().unreachable ? { limit: AWAY_LIMIT_MS } : {})

// The copy stood in for `request`; its answer still tells that the server is back, or only slow.
// `wasHasty`: the app gave it less than the usual time, which says nothing about the connection.
const noticeLateAnswer = async (request, { wasHasty }) => {
  try {
    await request
  } catch {
    return
  }
  if (!wasHasty) {
    noteSlowConnection()
  }
  markServerReachable()
}

// Any answer does, a refusal too, and also one that comes after the copy stood in.
const endOpeningOnAnswer = async (request) => {
  try {
    await request
  } catch (error) {
    if (isNetworkUnavailableError(error)) {
      return
    }
  }
  endOpening()
}

// Stands in for a request that is left without an answer. Null when the server answers, or when
// there is no copy and the app may as well go on waiting.
const serveUnanswered = async (request, read) => {
  const wasAway = offlineState.get().unreachable
  const isOpening = await isSilentOpening(request)
  const wasHasty = wasAway || isOpening
  if (!isOpening && !(await isWithoutAnswer(request))) {
    return null
  }
  let result
  try {
    result = await readOffline(read)
  } catch (error) {
    // Not in the copy. The server may be back since it was last asked, or only slow to begin: only
    // it can show this.
    if (wasHasty && !(await isLeftUnanswered(request))) {
      return null
    }
    markServerUnreachable()
    void noticeLateAnswer(request, { wasHasty })
    throw error
  }
  if (result === undefined) {
    return null
  }
  markServerUnreachable({ servedOffline: true })
  void noticeLateAnswer(request, { wasHasty })
  return { result }
}

// A GET that falls back to the offline copy when the server cannot be reached, or does not answer.
export const withOfflineFallback = async (request, read) => {
  if (offlineState.get().available && isBrowserOffline()) {
    const result = await readOffline(read).catch(() => {})
    if (result !== undefined) {
      markServerUnreachable({ servedOffline: true })
      return result
    }
  }

  const requested = request()
  void endOpeningOnAnswer(requested)
  const served = canKeepOfflineCopy() ? await serveUnanswered(requested, read) : null
  if (served) {
    return served.result
  }

  try {
    const result = await requested
    markServerReachable()
    return result
  } catch (error) {
    if (!isNetworkUnavailableError(error)) {
      throw error
    }
    return serveOffline(read, error)
  }
}

const saveOnDevice = async (entryIds, updates, options) =>
  Boolean(await readOffline((runtime) => runtime.enqueueEntryUpdates(entryIds, updates, options)))

const discardOnDevice = (entryIds, updates) =>
  readOffline((runtime) => runtime.discardChanges(entryIds, updates))

// Sends what waits on the device, as soon as startOfflineReading can.
let sendWaitingSoon = () => {}

// The server took the change, or refused it: it does not wait on the device any more.
const settleOnDevice = async (entryIds, updates, { isSaved, isTaken }) => {
  if (isTaken) {
    await readOffline((runtime) => runtime.keepTakenChange(entryIds, updates))
  } else if (isSaved) {
    await discardOnDevice(entryIds, updates)
  }
  if (isSaved && offlineState.get().pendingCount > 0) {
    sendWaitingSoon()
  }
}

// `isOnDevice`: it waits there already, in the place of an earlier one.
const sendChange = async (send, change, updates, { isOnDevice }) => {
  const controller = new AbortController()
  const sending = send(controller.signal)
  const canKeep = canKeepOfflineCopy()
  // Without an answer nobody knows whether the server took it.
  const keepForLater = async () => {
    const isKept = await saveOnDevice(change.getCurrent(), updates, { mayBeTaken: true })
    if (isKept) {
      markServerUnreachable()
    }
    return isKept
  }
  let isSaved = isOnDevice
  if (canKeep) {
    const waiting = isLeftUnanswered(sending)
    if (await isLeavingBefore(waiting)) {
      isSaved = await saveOnDevice(change.getCurrent(), updates, { mayBeTaken: true })
    }
    if ((await waiting) && (await keepForLater())) {
      // Sent from the device from now on: this request must not follow a later change.
      controller.abort()
      return
    }
  }

  try {
    const result = await sending
    markServerReachable()
    void settleOnDevice(change.getCurrent(), updates, { isSaved, isTaken: canKeep })
    return result
  } catch (error) {
    if (isNetworkUnavailableError(error) && (await keepForLater())) {
      return
    }
    // With the key refused it was not turned down: what is on the device goes after the next sign-in.
    if (isSaved && error?.status !== 401) {
      // The reader is told that it failed: it must not be made later.
      void settleOnDevice(change.getCurrent(), updates, { isSaved, isTaken: false })
    }
    throw error
  }
}

// A phone that does not answer must not hold up the offline copy.
const getWaitingChanges = async () => {
  if (!nativeBridge()) {
    return []
  }
  const request = callNative("getWaitingChanges")
  if (await isLeftUnanswered(request, { limit: 2000 })) {
    return []
  }
  const result = await request
  return result?.changes ?? []
}

// The phone keeps the choices made in its widgets and notifications until it can send them. This one
// takes the place of older ones that still wait there. Resolves to the stories that had one, whose
// value was the opposite.
const overruleOnPhone = async (entryIds, { status, starred }) => {
  const result = await callNative("overruleChanges", {
    ids: entryIds,
    ...(status === undefined ? {} : { read: status === "read" }),
    ...(starred === undefined ? {} : { starred }),
  })
  return result?.ids ?? []
}

// The server refused a change and the reader goes back: so does the phone, except where a newer
// choice came before it answered.
const giveBackToPhone = async (change, overruled, { status, starred }) => {
  const ids = new Set(await overruled)
  const entryIds = change.getCurrent().filter((entryId) => ids.has(entryId))
  if (entryIds.length > 0) {
    await overruleOnPhone(entryIds, {
      status: status && (status === "read" ? "unread" : "read"),
      starred: starred === undefined ? undefined : !starred,
    })
  }
}

// Saves a change that is made without a connection. Where it took the place of an older one on the
// phone, the phone sends it by itself, and the server may have it before the reader sends it.
const saveForLater = async (entryIds, updates, { change, overruled }) => {
  if (!(await saveOnDevice(entryIds, updates, { mayBeTaken: false }))) {
    return false
  }
  const onPhone = new Set(await overruled)
  const maybeSent = change.getCurrent().filter((entryId) => onPhone.has(entryId))
  if (maybeSent.length > 0) {
    await saveOnDevice(maybeSent, updates, { mayBeTaken: true })
  }
  return true
}

/**
 * Takes in a choice made outside the reader, in a widget or a notification. The phone sends it. Here
 * it takes the place of an earlier one of the same story, and the copy shows it.
 */
export const keepOutsideChange = async (entryIds, updates) => {
  trackChange(entryIds, updates).end()
  if (canKeepOfflineCopy() || mayHaveWaitingChanges()) {
    await readOffline((runtime) => runtime.keepOutsideChange(entryIds, updates))
    if (offlineState.get().pendingCount > 0) {
      sendWaitingSoon()
    }
  }
}

// A read, unread or star change. Without a connection, or without an answer, it is saved and
// applied as if it succeeded; it is sent when the server is reachable again (see
// startOfflineReading). `send` receives the signal that ends the request.
export const withOfflineQueue = async (send, entryIds, updates) => {
  const overruled = overruleOnPhone(entryIds, updates)
  const change = trackChange(entryIds, updates)
  let isRefused = false
  try {
    const { available, pendingCount, unreachable } = offlineState.get()
    const isAway = unreachable || isBrowserOffline()
    // While others wait on the device this one goes there first, in the place of an earlier one of
    // the same story: the older value can then neither get lost nor be sent after it.
    const isOnDevice =
      available &&
      (isAway || pendingCount > 0) &&
      (await (isAway
        ? saveForLater(entryIds, updates, { change, overruled })
        : saveOnDevice(entryIds, updates, { mayBeTaken: true })))
    if (isOnDevice && isAway) {
      markServerUnreachable()
      sendWaitingSoon()
      return
    }
    if (!isOnDevice && pendingCount > 0) {
      await discardOnDevice(entryIds, updates)
    }
    return await sendChange(send, change, updates, { isOnDevice })
  } catch (error) {
    isRefused = true
    void giveBackToPhone(change, overruled, updates).finally(change.end)
    throw error
  } finally {
    if (!isRefused) {
      change.end()
    }
  }
}

// The saved server version lets the app start without a network for the account it belongs to.
export const resumeOfflineSession = async () => {
  if (getSettings("offlineArticleLimit") <= 0) {
    return null
  }
  const version = await readOffline((runtime) => runtime.getServerVersionForResume())
  if (version) {
    markServerUnreachable({ servedOffline: true })
  }
  return version ?? null
}

/**
 * The server check that the app makes before it opens on a server it has not verified yet, or with
 * changes still to send. Without a connection, or without an answer for a few seconds, an account
 * with saved articles opens on its copy: `{ status: "offline", version }`. The server was verified
 * when that copy was made.
 */
export const checkServerOrOpenOffline = async (check) => {
  const checking = check()
  if (canKeepOfflineCopy() && (await isLeftUnanswered(checking, { limit: OPENING_LIMIT_MS }))) {
    const version = await resumeOfflineSession()
    if (version) {
      return { status: "offline", version }
    }
  }
  try {
    return await checking
  } catch (error) {
    const version = isNetworkUnavailableError(error) ? await resumeOfflineSession() : null
    if (version) {
      return { status: "offline", version }
    }
    throw error
  }
}

export const clearOfflineData = async () => {
  resetOfflineState()
  await readOffline((runtime) => runtime.clear())
}

// Signed out by the server: the copy goes, but what waits to be sent stays for the next sign-in on
// it. `session` is the one refused: { sessionKey, server }.
export const keepWaitingChanges = async (session) => {
  resetOfflineState()
  if (await readOffline((runtime) => runtime.keepWaiting(session))) {
    // The next opening sends them before it asks for its lists.
    rememberWaitingChanges(true)
  }
}

// Offline reading is off. The copy may be from an earlier visit that nothing has read yet, so the
// device is asked, not the state. With changes still to send it stays, and the next opening,
// foregrounding or reconnection tries again. The runtime publishes what is left; the screen may
// still show stories of the copy, so `servedOffline` waits for the refresh.
const retireOfflineCopy = async () => {
  const result = await readOffline((runtime) => runtime.retire())
  if (result?.answered) {
    markServerReachable()
  }
}

// How long the app waits, on opening, for the server to take what an earlier visit left waiting.
const SEND_BEFORE_OPENING_LIMIT_MS = 3000

// Changes settled with the server after the app had already asked it for stories and counts.
let settledAfterOpening = 0

// A corrected choice counts too: the screen may still be showing it.
const countSettled = ({ conflicts, refused, sent }) => sent + conflicts + refused

/**
 * Sends what an earlier visit could not, before the app asks for its first lists and counts, so
 * they come with it. Resolves at once when nothing waits, and after a few seconds when the server
 * is slow: the sending goes on, and startOfflineReading refreshes the screen after it.
 */
export const sendChangesBeforeOpening = async () => {
  if (!mayHaveWaitingChanges() || isBrowserOffline()) {
    return
  }
  let hasOpened = false
  let timer = null
  const sending = readOffline((runtime) => runtime.replay())
    .then((result) => {
      if (hasOpened && result) {
        settledAfterOpening += countSettled(result)
      }
      return null
    })
    .catch(() => null)
  const limit = new Promise((resolve) => {
    timer = setTimeout(resolve, SEND_BEFORE_OPENING_LIMIT_MS)
  })
  await Promise.race([sending, limit])
  hasOpened = true
  clearTimeout(timer)
}

let lastSyncAt = 0

/**
 * Refreshes the offline copy from the server (newest unread, starred, sources and images).
 *
 * @returns {Promise<"synced" | "skipped" | "failed">} "synced" when the copy was refreshed,
 *   "skipped" when there was nothing to do (offline, offline reading off, or a superseded run),
 *   "failed" when the sync itself errored.
 */
export const syncOfflineCopy = async () => {
  if (isBrowserOffline()) {
    return "skipped"
  }
  if (getSettings("offlineArticleLimit") <= 0) {
    lastSyncAt = Date.now()
    await retireOfflineCopy()
    return "skipped"
  }
  if (!canKeepOfflineCopy()) {
    return "skipped"
  }
  if (offlineState.get().unreachable) {
    if (!(await isServerThere())) {
      return "failed"
    }
    markServerReachable()
  }
  lastSyncAt = Date.now()
  try {
    const runtime = await loadOfflineRuntime()
    const { status } = await runtime.sync()
    if (status === "synced") {
      return "synced"
    }
    // A change made meanwhile ended it, or some could not be sent: the next foregrounding tries again.
    lastSyncAt = 0
    return "skipped"
  } catch {
    // The copy stays as it was; the next opening, foregrounding or reconnection tries again.
    return "failed"
  }
}

const FOREGROUND_SYNC_INTERVAL_MS = 15 * 60 * 1000

// Whether this browser may hold a copy, or what is left of one that was turned off.
const mayHoldOfflineCopy = () => canKeepOfflineCopy() || getSettings("offlineArticleLimit") <= 0

const sendWaitingChanges = async () => {
  const runtime = await loadOfflineRuntime()
  const result = await runtime.replay()
  if (result.answered) {
    markServerReachable()
  }
  return {
    settled: countSettled(result),
    refused: result.refused,
    isStopped: Boolean(result.stopped),
  }
}

// How long after the server was last found away the app asks again by itself. Each time that
// nothing came of it doubles the wait, up to a little over five minutes.
const RETRY_MS = 20 * 1000
const MAX_RETRY_DOUBLINGS = 4

// Something on the screen or on the device still waits for the server.
const isUnsettled = () => {
  const { pendingCount, servedOffline, unreachable } = offlineState.get()
  return unreachable || servedOffline || pendingCount > 0
}

const isOnScreen = () => globalThis.document.visibilityState === "visible"

// Keeps the offline copy fresh for the signed-in session and settles what happened offline.
// `ready` resolves once the app's own startup requests are done; `onReconnected` refreshes what
// the screen showed from the offline copy, or without the changes sent since, and resolves when
// the new counts are in.
export const startOfflineReading = ({ ready, onReconnected }) => {
  let stopped = false
  let settling = null
  let cancelIdle = null
  let retryTimer = null
  let retryCount = 0

  // Sends what waits, then refreshes the screen and then the copy, so that the copy is made from
  // the new counts and nobody waits for the downloads. On opening, the lists may have come before a
  // change that an earlier visit left waiting.
  const settleNow = async ({ isOpening }) => {
    if (offlineState.get().unreachable) {
      if (isBrowserOffline() || !(await isServerThere())) {
        return
      }
      endOpening()
      markServerReachable()
    }
    const mayWait = offlineState.get().pendingCount > 0 || (isOpening && mayHoldOfflineCopy())
    const { settled, refused, isStopped } = mayWait
      ? await sendWaitingChanges()
      : { settled: 0, refused: 0, isStopped: false }
    const hasUnseen = settledAfterOpening + (isOpening ? settled : refused) > 0
    // Changes that the server does not take now show on top of its lists: these can come.
    const { servedOffline, unreachable } = offlineState.get()
    if (!stopped && (hasUnseen || (servedOffline && !unreachable))) {
      settledAfterOpening = 0
      clearServedOffline()
      await onReconnected()
    }
    // Nothing is replaced while changes wait. The downloads can take long: nobody waits for them.
    if (!isStopped) {
      void syncOfflineCopy()
    }
  }

  const settle = ({ isOpening = false } = {}) => {
    if (stopped) {
      return
    }
    settling ??= settleNow({ isOpening })
      .catch(() => null)
      .finally(() => {
        settling = null
        planRetry()
      })
  }

  // The connection can come back without the browser saying so: a signal too weak to be used was
  // never gone for it. While something waits and the app is on the screen, the server is asked again.
  const planRetry = () => {
    clearTimeout(retryTimer)
    retryTimer = null
    if (stopped) {
      return
    }
    if (!isUnsettled()) {
      retryCount = 0
      return
    }
    const delay = RETRY_MS * 2 ** Math.min(retryCount, MAX_RETRY_DOUBLINGS)
    retryCount += 1
    retryTimer = setTimeout(() => {
      retryTimer = null
      if (!isUnsettled()) {
        retryCount = 0
      } else if (isOnScreen()) {
        settle()
      }
    }, delay)
  }

  // For what a run on its way may have come too early for: a connection, or a change.
  const settleAgain = async () => {
    retryCount = 0
    if (settling) {
      await settling
      if (!isUnsettled()) {
        return
      }
    }
    settle()
  }
  sendWaitingSoon = settleAgain
  const handleOffline = () => {
    if (offlineState.get().available) {
      markServerUnreachable()
    }
  }
  const handleVisibilityChange = () => {
    if (!isOnScreen()) {
      return
    }
    if (isUnsettled()) {
      retryCount = 0
      settle()
    } else if (Date.now() - lastSyncAt > FOREGROUND_SYNC_INTERVAL_MS) {
      void syncOfflineCopy()
    }
  }
  // A request answered by the server after an outage (for example, a pull to refresh).
  const unsubscribe = offlineState.listen((state, previous) => {
    if (previous.unreachable && !state.unreachable && (state.servedOffline || state.pendingCount)) {
      settle()
    } else if (!settling && !retryTimer && isUnsettled()) {
      planRetry()
    }
  })

  globalThis.addEventListener("online", settleAgain)
  globalThis.addEventListener("offline", handleOffline)
  globalThis.document.addEventListener("visibilitychange", handleVisibilityChange)
  void ready.then(() => {
    if (!stopped) {
      cancelIdle = scheduleWhenIdle(() => settle({ isOpening: true }))
    }
    return null
  })

  return () => {
    stopped = true
    cancelIdle?.()
    clearTimeout(retryTimer)
    if (sendWaitingSoon === settleAgain) {
      sendWaitingSoon = () => {}
    }
    unsubscribe()
    globalThis.removeEventListener("online", settleAgain)
    globalThis.removeEventListener("offline", handleOffline)
    globalThis.document.removeEventListener("visibilitychange", handleVisibilityChange)
  }
}

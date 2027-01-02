import { atom } from "nanostores"

import { eraseChoices, sendChoices } from "@/apis/reader-choices"
import { authState } from "@/store/authState"
import { dataState } from "@/store/dataState"
import {
  highlightsState,
  readStoredHighlights,
  replaceStoredHighlights,
} from "@/store/highlightsState"
import { homeIdentityState } from "@/store/homePageState"
import {
  currentHomePreferencesState,
  saveCurrentHomePreferences,
} from "@/store/homePreferencesState"
import { muteState, replaceMutes } from "@/store/muteState"
import { forgetDroppedPlaces } from "@/store/readingContinuityState"
import { pinnedSourcesState, sourceTintsState, updateSettings } from "@/store/settingsState"
import {
  getAgreedPlaces,
  getSharedPlaces,
  removeSharedPlaces,
  setAgreedPlaces,
  setSharedPlaces,
  SHARED_PLACES_KEY,
  sharedPlacesState,
} from "@/store/sharedPlacesState"
import { smartViewsState, updateSmartViews } from "@/store/smartViewsState"
import { hasProvisionedApiKey } from "@/utils/auth"
import { createChoiceKinds } from "@/utils/choice-kinds"
import {
  createChoicesRecord,
  noteEdits,
  retryLeftovers,
  sanitizeChoicesRecord,
} from "@/utils/choices-record"
import { syncChoices } from "@/utils/choices-sync"
import { getHighlightAccount } from "@/utils/highlights"
import { getHomeIdentityKey } from "@/utils/home-page"
import { getBackoffMs } from "@/utils/reading-signals-flush"
import { findDroppedPlaces } from "@/utils/shared-places"
import { getSmartViews } from "@/utils/smart-views"
import { hasStoredRecord } from "@/utils/stored-record"

// The reader's choices on every device (ADR 0006): off until they turn it on here. While off nothing
// is sent, asked or noted. What passes and how two devices agree is in `utils/choice-kinds.js` and
// `utils/choices-sync.js`; this is the storage, the moment and what the settings screen shows.
const STORAGE_KEY = "choices-sync-v1"
const LOCK = "newsflux-choices-sync"
const NOTE_DELAY_MS = 300
const SEND_DELAY_MS = 3000
const BUSY_DELAY_MS = 5000
// Coming back to the app asks again, but not at every glance at another app.
const RETURN_AFTER_MS = 30_000

/**
 * `isOn`, and what became of the last exchange: "waiting" until the first one ends; "failed", the
 * server did not answer; "short", something did not fit; "newer", a later version of the app left
 * something here this one may not touch. `isErased`: the copy was erased from another device.
 *
 * @typedef {{
 *   isOn: boolean, status: "waiting" | "done" | "failed" | "short" | "newer",
 *   syncedAt: number | null, isErased: boolean,
 * }} ChoicesSyncView
 */

/** @type {ChoicesSyncView} */
const OFF = Object.freeze({ isOn: false, status: "waiting", syncedAt: null, isErased: false })
export const choicesSyncState = atom(OFF)

const getScope = () => getHomeIdentityKey(homeIdentityState.get())

/** Runs a write that throws when the browser has no room. */
const attempt = (write) => {
  try {
    write()
    return true
  } catch {
    return false
  }
}

const createSettingStore = (name, state) => ({
  get: () => state.get(),
  set: (value) => attempt(() => updateSettings({ [name]: value })),
  isLost: () => !hasStoredRecord("settings", (record) => !Array.isArray(record)),
})
const hasAccounts = ({ accounts }) => Array.isArray(accounts)

// What the other devices sent. A story that left the list there is forgotten here too.
const takePlaces = (places) =>
  attempt(() => {
    const before = getSharedPlaces(getScope())
    setSharedPlaces(getScope(), places)
    forgetDroppedPlaces(findDroppedPlaces(before, places))
  })

const KINDS = createChoiceKinds({
  getHighlightAccount: () => getHighlightAccount(dataState.get().currentUser),
  getScope,
  now: Date.now,
  highlights: {
    get: readStoredHighlights,
    set: (highlights) => replaceStoredHighlights(highlights) === "saved",
    isLost: () => !hasStoredRecord("highlights-v1", ({ highlights }) => Array.isArray(highlights)),
  },
  home: {
    get: () => currentHomePreferencesState.get(),
    set: saveCurrentHomePreferences,
    isLost: () => !hasStoredRecord("home-preferences-v1", hasAccounts),
  },
  mutes: {
    get: () => muteState.get(),
    set: (mutes) => attempt(() => replaceMutes(mutes)),
    isLost: () => !hasStoredRecord("mutes-v1", Array.isArray),
  },
  pins: createSettingStore("pinnedSources", pinnedSourcesState),
  places: {
    get: () => getSharedPlaces(getScope()),
    set: takePlaces,
    isLost: () => !hasStoredRecord(SHARED_PLACES_KEY, (record) => record.account === getScope()),
    getAgreed: () => getAgreedPlaces(getScope()),
    setAgreed: (places) => attempt(() => setAgreedPlaces(getScope(), places)),
  },
  tints: createSettingStore("sourceTints", sourceTintsState),
  views: {
    get: () => getSmartViews(smartViewsState.get(), getScope()),
    set: (views) => attempt(() => updateSmartViews(getScope(), () => views)),
    isLost: () => !hasStoredRecord("smart-views-v1", hasAccounts),
  },
})

const load = () => {
  try {
    return sanitizeChoicesRecord(
      JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"),
      getScope(),
    )
  } catch {
    return null
  }
}
const save = (record) => localStorage.setItem(STORAGE_KEY, JSON.stringify(record))

const show = (changes) => choicesSyncState.set({ ...choicesSyncState.get(), ...changes })

/** Who is signed in is known: before that, every list looks empty. */
const isReady = () => Boolean(getScope() && getHighlightAccount(dataState.get().currentUser))

/** @type {ReturnType<typeof setTimeout> | undefined} */
let sendTimer
/** @type {ReturnType<typeof setTimeout> | undefined} */
let noteTimer

/**
 * From one turn of the switch, or one sign-in, to the next. What was asked in an earlier one changes
 * nothing any more: its requests are dropped, and an answer that still comes finds another session.
 *
 * `draft` is the record while this device joins. Nothing is stored before the first exchange worked,
 * so neither another tab nor the next start takes the attempt for sharing that is on.
 *
 * @typedef {{
 *   requests: AbortController, isBusy: boolean, failures: number,
 *   draft: import("@/utils/choices-record").ChoicesRecord | null,
 * }} Session
 */

/** @returns {Session} */
const createSession = () => ({
  requests: new AbortController(),
  isBusy: false,
  failures: 0,
  draft: null,
})
let session = createSession()

const clearTimers = () => {
  globalThis.clearTimeout(sendTimer)
  globalThis.clearTimeout(noteTimer)
  sendTimer = undefined
  noteTimer = undefined
}

const startSession = () => {
  clearTimers()
  session.requests.abort()
  session = createSession()
  return session
}

/** Forgets what was agreed with the server; the choices themselves stay, here and there. */
const forget = (changes = {}) => {
  startSession()
  localStorage.removeItem(STORAGE_KEY)
  removeSharedPlaces()
  choicesSyncState.set({ ...OFF, ...changes })
}

const schedule = (delayMs) => {
  globalThis.clearTimeout(sendTimer)
  sendTimer = globalThis.setTimeout(() => {
    void exchange()
  }, delayMs)
}

// One tab talks at a time; without Web Locks each talks on its own, which only costs a request.
const withLock = (task) => {
  const locks = globalThis.navigator?.locks
  return typeof locks?.request === "function"
    ? locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? task() : "busy"))
    : task()
}

const readRecord = ({ draft }) => (draft && draft.account !== getScope() ? null : (draft ?? load()))
const keepRecord = (own, record) => {
  if (own.draft) {
    own.draft = record
  } else {
    save(record)
  }
}

/** @param {Session} own */
const run = (own) =>
  syncChoices({
    kinds: KINDS,
    load: () => (own === session ? readRecord(own) : null),
    now: Date.now,
    save: (record) => keepRecord(own, record),
    send: (request) => sendChoices(request, own.requests.signal),
  })

const settle = (outcome) => {
  switch (outcome) {
    case "erased": {
      forget({ isErased: true })
      break
    }
    case "unreadable": {
      show({ status: "newer" })
      break
    }
    case "done": {
      const record = load()
      const isShort = record && (record.isShort || Object.keys(record.refused).length > 0)
      show({ status: isShort ? "short" : "done", syncedAt: Date.now() })
      break
    }
    default: // "stopped": turned off, or another account, while the server answered
  }
}

const exchange = async () => {
  if (!choicesSyncState.get().isOn || !isReady()) {
    return
  }
  const own = session
  if (own.isBusy) {
    schedule(BUSY_DELAY_MS)
    return
  }
  own.isBusy = true
  try {
    const outcome = await withLock(() => run(own))
    if (own !== session) {
      return
    }
    if (outcome === "busy") {
      schedule(BUSY_DELAY_MS)
      return
    }
    own.failures = 0
    settle(outcome)
  } catch {
    if (own === session) {
      own.failures += 1
      show({ status: "failed" })
      schedule(getBackoffMs(own.failures))
    }
  } finally {
    own.isBusy = false
  }
}

const note = () => {
  globalThis.clearTimeout(noteTimer)
  noteTimer = undefined
  const record = isReady() ? readRecord(session) : null
  if (!record) {
    return false
  }
  const noted = noteEdits(record, KINDS, Date.now())
  if (noted !== record) {
    attempt(() => keepRecord(session, noted))
  }
  return Object.keys(noted.edits).length > 0
}

// Also while the server answers, and while this device joins: the time of a change is when it was
// made. What an answer puts in place is noted with it, so it is no change by the time this looks.
const handleChange = () => {
  if ((!choicesSyncState.get().isOn && !session.draft) || noteTimer !== undefined) {
    return
  }
  noteTimer = globalThis.setTimeout(() => {
    if (note()) {
      schedule(SEND_DELAY_MS)
    }
  }, NOTE_DELAY_MS)
}

const handleVisibility = () => {
  if (document.visibilityState === "hidden") {
    if (choicesSyncState.get().isOn && note()) {
      globalThis.clearTimeout(sendTimer)
      void exchange() // now: a hidden page may not see its next timer
    }
    return
  }
  const { isOn, syncedAt } = choicesSyncState.get()
  if (isOn && Date.now() - (syncedAt ?? 0) > RETURN_AFTER_MS) {
    schedule(0)
  }
}

const handleOnline = () => {
  if (choicesSyncState.get().isOn) {
    schedule(0)
  }
}

/** Another tab turned it on or off. */
const handleStorage = ({ key }) => {
  if (key === STORAGE_KEY || key === null) {
    const isOn = load() !== null
    if (isOn !== choicesSyncState.get().isOn) {
      startSession()
      choicesSyncState.set({ ...OFF, isOn })
    }
  }
}

const begin = () => {
  const record = isReady() ? load() : null
  if (Boolean(record) === choicesSyncState.get().isOn) {
    return
  }
  startSession()
  choicesSyncState.set({ ...OFF, isOn: Boolean(record) })
  if (record) {
    attempt(() => save(retryLeftovers(record)))
    schedule(0)
  }
}

/** For the whole session of an account: starts by itself when sharing is on here. */
export const startChoicesSync = () => {
  const stops = [
    homeIdentityState.subscribe(begin),
    muteState.listen(handleChange),
    smartViewsState.listen(handleChange),
    pinnedSourcesState.listen(handleChange),
    sourceTintsState.listen(handleChange),
    currentHomePreferencesState.listen(handleChange),
    highlightsState.listen(handleChange),
    sharedPlacesState.listen(handleChange),
  ]
  document.addEventListener("visibilitychange", handleVisibility)
  globalThis.addEventListener("online", handleOnline)
  globalThis.addEventListener("storage", handleStorage)
  return () => {
    for (const stop of stops) {
      stop()
    }
    document.removeEventListener("visibilitychange", handleVisibility)
    globalThis.removeEventListener("online", handleOnline)
    globalThis.removeEventListener("storage", handleStorage)
    startSession()
    choicesSyncState.set(OFF)
  }
}

/**
 * Turns sharing on here. It stays off when the first exchange fails, so the switch never says more
 * than what happened. "cancelled": the reader, or another account, went on to something else.
 *
 * @returns {Promise<"on" | "cancelled" | "missing" | "needs_key" | "newer" | "unreachable">}
 */
export const turnOnChoicesSync = async () => {
  if (!hasProvisionedApiKey(authState.get())) {
    return "needs_key"
  }
  if (!isReady()) {
    return "unreachable"
  }
  const own = startSession()
  own.draft = createChoicesRecord(getScope())
  try {
    const outcome = await run(own)
    if (outcome === "stopped" || own !== session) {
      return "cancelled"
    }
    if (outcome !== "done") {
      return outcome === "unreadable" ? "newer" : "unreachable"
    }
    save(own.draft)
    own.draft = null
    choicesSyncState.set({ ...OFF, isOn: true })
    settle(outcome)
    return "on"
  } catch (error) {
    if (own !== session) {
      return "cancelled"
    }
    return error?.isMissing ? "missing" : "unreachable"
  } finally {
    own.draft = null
    if (own === session && !choicesSyncState.get().isOn) {
      removeSharedPlaces() // what joining took before it failed
    }
  }
}

export const turnOffChoicesSync = () => forget()
export const dismissErasedNotice = () => show({ isErased: false })

/**
 * Deletes the server's copy and stops sharing here; every device keeps its own choices. What was on
 * its way is dropped first, a device that is joining included, or it could put the copy back.
 */
export const eraseChoicesOnServer = async () => {
  const own = startSession()
  own.isBusy = true
  try {
    const { deleted } = await eraseChoices()
    if (own === session) {
      forget()
    }
    return deleted
  } finally {
    own.isBusy = false
    if (own === session && choicesSyncState.get().isOn) {
      schedule(SEND_DELAY_MS) // not erased: the sharing goes on
    }
  }
}

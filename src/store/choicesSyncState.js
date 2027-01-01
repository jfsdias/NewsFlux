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
import { pinnedSourcesState, sourceTintsState, updateSettings } from "@/store/settingsState"
import { smartViewsState, updateSmartViews } from "@/store/smartViewsState"
import { hasProvisionedApiKey } from "@/utils/auth"
import { createChoiceKinds } from "@/utils/choice-kinds"
import {
  createChoicesRecord,
  noteEdits,
  retryLeftovers,
  sanitizeChoicesRecord,
  syncChoices,
} from "@/utils/choices-sync"
import { getHighlightAccount } from "@/utils/highlights"
import { getHomeIdentityKey } from "@/utils/home-page"
import { getBackoffMs } from "@/utils/reading-signals-flush"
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
  isLost: () => !hasStoredRecord("settings"),
})

const KINDS = createChoiceKinds({
  getHighlightAccount: () => getHighlightAccount(dataState.get().currentUser),
  getScope,
  now: Date.now,
  highlights: {
    get: readStoredHighlights,
    set: (highlights) => replaceStoredHighlights(highlights) === "saved",
    isLost: () => !hasStoredRecord("highlights-v1"),
  },
  home: {
    get: () => currentHomePreferencesState.get(),
    set: saveCurrentHomePreferences,
    isLost: () => !hasStoredRecord("home-preferences-v1"),
  },
  mutes: {
    get: () => muteState.get(),
    set: (mutes) => attempt(() => replaceMutes(mutes)),
    isLost: () => !hasStoredRecord("mutes-v1"),
  },
  pins: createSettingStore("pinnedSources", pinnedSourcesState),
  tints: createSettingStore("sourceTints", sourceTintsState),
  views: {
    get: () => getSmartViews(smartViewsState.get(), getScope()),
    set: (views) => attempt(() => updateSmartViews(getScope(), () => views)),
    isLost: () => !hasStoredRecord("smart-views-v1"),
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
let failures = 0
let isRunning = false

const clearTimers = () => {
  globalThis.clearTimeout(sendTimer)
  globalThis.clearTimeout(noteTimer)
  sendTimer = undefined
  noteTimer = undefined
}

/** Forgets what was agreed with the server; the choices themselves stay, here and there. */
const forget = (changes = {}) => {
  clearTimers()
  failures = 0
  localStorage.removeItem(STORAGE_KEY)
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

const run = () => syncChoices({ kinds: KINDS, load, now: Date.now, save, send: sendChoices })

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
  if (isRunning) {
    schedule(BUSY_DELAY_MS)
    return
  }
  isRunning = true
  try {
    const outcome = await withLock(run)
    if (outcome === "busy") {
      schedule(BUSY_DELAY_MS)
      return
    }
    failures = 0
    settle(outcome)
  } catch {
    failures += 1
    if (choicesSyncState.get().isOn) {
      show({ status: "failed" })
      schedule(getBackoffMs(failures))
    }
  } finally {
    isRunning = false
  }
}

const note = () => {
  globalThis.clearTimeout(noteTimer)
  noteTimer = undefined
  const record = load()
  if (!record || !isReady()) {
    return false
  }
  const noted = noteEdits(record, KINDS, Date.now())
  if (noted !== record) {
    attempt(() => save(noted))
  }
  return Object.keys(noted.edits).length > 0
}

const handleChange = () => {
  if (!choicesSyncState.get().isOn || isRunning || noteTimer !== undefined) {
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
      clearTimers()
      choicesSyncState.set({ ...OFF, isOn })
    }
  }
}

const begin = () => {
  const record = isReady() ? load() : null
  if (Boolean(record) === choicesSyncState.get().isOn) {
    return
  }
  clearTimers()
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
    clearTimers()
    failures = 0
    choicesSyncState.set(OFF)
  }
}

/**
 * Turns sharing on here. It stays off when the first exchange fails, so the switch never says more
 * than what happened.
 *
 * @returns {Promise<"on" | "missing" | "needs_key" | "unreachable">}
 */
export const turnOnChoicesSync = async () => {
  if (!hasProvisionedApiKey(authState.get())) {
    return "needs_key"
  }
  if (!isReady()) {
    return "unreachable"
  }
  try {
    save(createChoicesRecord(getScope()))
    const outcome = await run()
    if (outcome !== "done") {
      forget()
      return "unreachable"
    }
    choicesSyncState.set({ ...OFF, isOn: true })
    settle(outcome)
    return "on"
  } catch (error) {
    forget()
    return error?.isMissing ? "missing" : "unreachable"
  }
}

export const turnOffChoicesSync = () => forget()
export const dismissErasedNotice = () => show({ isErased: false })

/** Deletes the server's copy and stops sharing here; every device keeps its own choices. */
export const eraseChoicesOnServer = async () => {
  const { deleted } = await eraseChoices()
  forget()
  return deleted
}

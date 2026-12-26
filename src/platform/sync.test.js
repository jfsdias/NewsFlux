import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { beforeEach, test } from "node:test"

const makeStore = (initial) => {
  let value = initial
  const listeners = new Set()
  return {
    get: () => value,
    set: (next) => {
      value = next
      for (const listener of listeners) {
        listener(value)
      }
    },
    listen: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      listener(value)
      return () => listeners.delete(listener)
    },
  }
}

const calls = []
const authState = makeStore({ server: "https://rss.example", token: "tok" })
const settingsState = makeStore({
  offlineArticleLimit: 0,
  hideCounts: false,
  aiSummaryFocus: [],
  aiSummaryLanguage: "",
  aiSummaryLength: "standard",
})

const noop = () => {}
const noopStore = (value) => ({ get: () => value, set: noop, listen: noop, subscribe: noop })

globalThis.document = {
  visibilityState: "hidden",
  documentElement: { dataset: {} },
  addEventListener: noop,
}
globalThis.MutationObserver = class {
  observe() {}
}

globalThis.__syncTest = {
  keepScreenOnWhileReading: noop,
  callNative: async (method, options) => {
    calls.push([method, options])
    return null
  },
  haptic: noop,
  onNative: () => noop,
  applyDeviceIntelligence: noop,
  deviceLanguage: (lang) => lang ?? "",
  plainStoryText: () => "",
  refreshDeviceIntelligence: async () => {},
  publishedSnapshot: () => null,
  rememberSnapshot: noop,
  describePlace: () => "",
  placeToResume: () => null,
  resumePlace: async () => {},
  safeLaunchAction: () => "",
  safeLaunchRoute: () => "",
  applyOutsideChanges: noop,
  openedSource: () => null,
  quickSources: () => [],
  withOpened: (list) => list,
  patchSnapshot: () => null,
  buildSources: () => [],
  closeModals: noop,
  router: { subscribe: noop, navigate: async () => {}, state: { location: { pathname: "/" } } },
  authState,
  contentState: noopStore({ entries: [], activeContent: null }),
  invalidateArticleList: noop,
  setActiveContent: noop,
  setFilterString: noop,
  catalogFeedsState: noopStore([]),
  feedsState: noopStore([]),
  getDataSessionRevision: () => 0,
  globallyHiddenFeedIdsState: noopStore(new Set()),
  unreadTotalState: noopStore(0),
  addableItemsState: noopStore([]),
  lastPlaceState: noopStore(""),
  nativeSpeechState: noopStore({ status: "idle" }),
  phoneAiOfferedState: noopStore("1"),
  readerAddressState: noopStore(""),
  recentSourcesState: noopStore([]),
  settingsState,
  updateSettings: noop,
  isValidAuth: (auth) => Boolean(auth?.server && auth?.token),
  subscribeEntryStatusMutationEvents: noop,
  SUMMARY_ENGINE_DEVICE: "device",
}

const moduleExports = {
  "./awake": { default: "keepScreenOnWhileReading" },
  "./bridge": { callNative: "callNative", haptic: "haptic", onNative: "onNative" },
  "./device-intelligence": {
    applyDeviceIntelligence: "applyDeviceIntelligence",
    deviceLanguage: "deviceLanguage",
    plainStoryText: "plainStoryText",
    refreshDeviceIntelligence: "refreshDeviceIntelligence",
  },
  "./home-stories": {
    publishedSnapshot: "publishedSnapshot",
    rememberSnapshot: "rememberSnapshot",
  },
  "./last-place": {
    describePlace: "describePlace",
    placeToResume: "placeToResume",
    resumePlace: "resumePlace",
  },
  "./launch": { safeLaunchAction: "safeLaunchAction", safeLaunchRoute: "safeLaunchRoute" },
  "./outside-changes": { default: "applyOutsideChanges" },
  "./recent-sources": {
    openedSource: "openedSource",
    quickSources: "quickSources",
    withOpened: "withOpened",
  },
  "./snapshot": { patchSnapshot: "patchSnapshot" },
  "./sources": { default: "buildSources" },
  "@/hooks/useModalToggle": { closeModals: "closeModals" },
  "@/routes": { default: "router" },
  "@/store/authState": { authState: "authState" },
  "@/store/contentState": {
    contentState: "contentState",
    invalidateArticleList: "invalidateArticleList",
    setActiveContent: "setActiveContent",
    setFilterString: "setFilterString",
  },
  "@/store/dataState": {
    catalogFeedsState: "catalogFeedsState",
    feedsState: "feedsState",
    getDataSessionRevision: "getDataSessionRevision",
    globallyHiddenFeedIdsState: "globallyHiddenFeedIdsState",
    unreadTotalState: "unreadTotalState",
  },
  "@/store/nativeAppState": {
    addableItemsState: "addableItemsState",
    lastPlaceState: "lastPlaceState",
    nativeSpeechState: "nativeSpeechState",
    phoneAiOfferedState: "phoneAiOfferedState",
    readerAddressState: "readerAddressState",
    recentSourcesState: "recentSourcesState",
  },
  "@/store/settingsState": { settingsState: "settingsState", updateSettings: "updateSettings" },
  "@/utils/auth": { default: "isValidAuth" },
  "@/utils/entry-status-mutation-events": {
    subscribeEntryStatusMutationEvents: "subscribeEntryStatusMutationEvents",
  },
  "@/utils/shortcut-summary": { SUMMARY_ENGINE_DEVICE: "SUMMARY_ENGINE_DEVICE" },
}

registerHooks({
  resolve: (specifier, context, nextResolve) => {
    const spec = moduleExports[specifier]
    if (!spec) {
      return nextResolve(specifier, context)
    }
    const lines = Object.entries(spec).map(([exported, key]) =>
      exported === "default"
        ? `export default globalThis.__syncTest.${key};`
        : `export const ${exported} = globalThis.__syncTest.${key};`,
    )
    return {
      shortCircuit: true,
      url: `data:text/javascript,${encodeURIComponent(lines.join("\n"))}`,
    }
  },
})

const { default: startNativeSync } = await import(new URL("sync.js", import.meta.url))

startNativeSync()
const initialCalls = [...calls]

beforeEach(() => {
  calls.length = 0
})

const choiceCalls = (method, list = calls) =>
  list.filter(([name]) => name === method).map(([, arg]) => arg)

test("syncs hideCounts and keepArticles at start, on change, and again after account change", () => {
  assert.deepEqual(choiceCalls("hideCounts", initialCalls), [{ on: false }])
  assert.deepEqual(choiceCalls("keepArticles", initialCalls), [{ on: false }])

  settingsState.set({ ...settingsState.get(), hideCounts: true })
  assert.deepEqual(choiceCalls("hideCounts"), [{ on: true }])
  assert.deepEqual(choiceCalls("keepArticles"), [])

  // Unrelated setting change does not send duplicates.
  calls.length = 0
  settingsState.set({ ...settingsState.get(), aiSummaryLength: "brief" })
  assert.deepEqual(choiceCalls("hideCounts"), [])
  assert.deepEqual(choiceCalls("keepArticles"), [])

  // Switching to another account re-sends current choices because native storage cleared.
  authState.set({ server: "https://other.example", token: "tok2" })
  assert.deepEqual(choiceCalls("hideCounts"), [{ on: true }])
  assert.deepEqual(choiceCalls("keepArticles"), [{ on: false }])

  // Signing out sends false; turning hideCounts off updates it.
  calls.length = 0
  authState.set({})
  assert.deepEqual(choiceCalls("hideCounts"), [{ on: false }])

  calls.length = 0
  authState.set({ server: "https://rss.example", token: "tok" })
  assert.deepEqual(choiceCalls("hideCounts"), [{ on: true }])

  calls.length = 0
  settingsState.set({ ...settingsState.get(), hideCounts: false, offlineArticleLimit: 50 })
  assert.deepEqual(choiceCalls("hideCounts"), [{ on: false }])
  assert.deepEqual(choiceCalls("keepArticles"), [{ on: true }])
})

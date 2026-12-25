/** Keeps the phone's side (widgets, notifications, system bars, player) in step with the reader. */
import keepScreenOnWhileReading from "./awake"
import { callNative, haptic, onNative } from "./bridge"
import {
  applyDeviceIntelligence,
  deviceLanguage,
  plainStoryText,
  refreshDeviceIntelligence,
} from "./device-intelligence"
import { publishedSnapshot, rememberSnapshot } from "./home-stories"
import { describePlace, placeToResume, resumePlace } from "./last-place"
import { safeLaunchAction, safeLaunchRoute } from "./launch"
import { openedSource, quickSources, withOpened } from "./recent-sources"
import { patchSnapshot } from "./snapshot"
import buildSources from "./sources"

import { acceptEntriesStatus } from "@/hooks/useEntryActions"
import { closeModals } from "@/hooks/useModalToggle"
import router from "@/routes"
import { authState } from "@/store/authState"
import {
  contentState,
  invalidateArticleList,
  setActiveContent,
  setEntries,
  setFilterString,
} from "@/store/contentState"
import {
  catalogFeedsState,
  feedsState,
  getDataSessionRevision,
  globallyHiddenFeedIdsState,
  unreadTotalState,
} from "@/store/dataState"
import {
  addableItemsState,
  lastPlaceState,
  nativeSpeechState,
  phoneAiOfferedState,
  readerAddressState,
  recentSourcesState,
} from "@/store/nativeAppState"
import { settingsState, updateSettings } from "@/store/settingsState"
import isValidAuth from "@/utils/auth"
import { subscribeEntryStatusMutationEvents } from "@/utils/entry-status-mutation-events"
import { patchEntries } from "@/utils/fetched-content"
import { SUMMARY_ENGINE_DEVICE } from "@/utils/shortcut-summary"

const PATCH_DELAY_MS = 800
const SOURCES_DELAY_MS = 1500
const READING_TEXT_DELAY_MS = 800

const syncSession = () => {
  let sent = ""
  const send = () => {
    const auth = authState.get()
    const readerUrl = readerAddressState.get()
    // Only an API key is shared with the widgets and the background refresh, never a password.
    const session =
      isValidAuth(auth) && auth.token ? { server: auth.server, token: auth.token } : null
    const key = JSON.stringify([session, readerUrl])
    if (key === sent) {
      return
    }
    sent = key
    if (session) {
      void callNative("setSession", { ...session, readerUrl })
    } else {
      rememberSnapshot(null)
      void callNative("clearSession")
    }
  }
  authState.subscribe(send)
  readerAddressState.listen(send)
}

// The choices of the source widget and shortcuts, sent again only when they change. Another account
// starts from nothing on the phone's side, so it always gets its own.
const syncSources = () => {
  let sent = ""
  let sentQuick = ""
  let timer = null
  const send = () => {
    timer = null
    const sources = buildSources(catalogFeedsState.get(), globallyHiddenFeedIdsState.get())
    const key = JSON.stringify(sources)
    if (sources.length === 0 || !isValidAuth(authState.get())) {
      return
    }
    if (key !== sent) {
      sent = key
      void callNative("publishSources", { sources })
    }
    const quick = quickSources(recentSourcesState.get(), sources)
    const quickKey = JSON.stringify(quick)
    if (quickKey !== sentQuick) {
      sentQuick = quickKey
      void callNative("setQuickSources", { sources: quick })
    }
  }
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(send, SOURCES_DELAY_MS)
  }
  catalogFeedsState.subscribe(schedule)
  globallyHiddenFeedIdsState.listen(schedule)
  recentSourcesState.listen(schedule)
  router.subscribe(({ location }) => {
    const id = openedSource(location.pathname)
    const recent = recentSourcesState.get()
    if (id !== null && id !== recent[0]) {
      recentSourcesState.set(withOpened(recent, id))
    }
  })
  authState.listen((auth) => {
    sent = ""
    sentQuick = ""
    if (!isValidAuth(auth)) {
      recentSourcesState.set([])
    }
    schedule()
  })
}

// Full texts of what arrives while the app is closed follow the offline reading choice.
const syncOfflineChoice = () => {
  let sent = null
  const send = () => {
    const on = settingsState.get().offlineArticleLimit > 0 && isValidAuth(authState.get())
    if (on !== sent) {
      sent = on
      void callNative("keepArticles", { on })
    }
  }
  settingsState.subscribe(send)
  authState.listen(() => {
    sent = null
    send()
  })
}

// Stories read or saved anywhere in the reader change in the widgets too.
const syncChanges = () => {
  const changes = new Map()
  let timer = null
  const flush = () => {
    timer = null
    const snapshot = publishedSnapshot()
    // Before the sources arrive the total is an empty sum, not "nothing unread".
    const unread = feedsState.get().length > 0 ? unreadTotalState.get() : snapshot?.unread
    const next = snapshot && patchSnapshot(snapshot, { changes, unread })
    changes.clear()
    if (next) {
      rememberSnapshot(next)
      void callNative("publishSnapshot", next)
    }
  }
  const schedule = () => {
    timer ??= setTimeout(flush, PATCH_DELAY_MS)
  }
  // A widget or notification can open a story without ever showing Home: go on from the stories the
  // phone already has.
  const resume = async () => {
    const stored = await callNative("getSnapshot")
    if (stored?.snapshot && !publishedSnapshot()) {
      rememberSnapshot(stored.snapshot)
      schedule()
    }
  }
  void resume()
  unreadTotalState.listen(schedule)
  subscribeEntryStatusMutationEvents(({ entryIds, targetStatus, previousStatuses, outcome }) => {
    for (const id of entryIds) {
      const status = outcome === "rejected" ? previousStatuses[id] : targetStatus
      changes.set(id, { ...changes.get(id), read: status === "read" })
    }
    schedule()
  })
  contentState.listen(({ entries, activeContent }) => {
    const snapshot = publishedSnapshot()
    if (!snapshot) {
      return
    }
    const known = new Map(
      [...snapshot.essentials, ...snapshot.latest].map((story) => [story.id, story.starred]),
    )
    for (const entry of [...entries, activeContent]) {
      if (entry && known.has(entry.id) && known.get(entry.id) !== Boolean(entry.starred)) {
        changes.set(entry.id, { ...changes.get(entry.id), starred: Boolean(entry.starred) })
        schedule()
      }
    }
  })
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && timer !== null) {
      clearTimeout(timer)
      flush()
    }
  })
}

// The story as the reader knows it: from the open list, else from what the phone was given.
const knownEntry = (id) => {
  const { activeContent, entries } = contentState.get()
  const entry =
    entries.find((item) => item.id === id) ?? (activeContent?.id === id && activeContent)
  if (entry) {
    return entry
  }
  const { essentials = [], latest = [] } = publishedSnapshot() ?? {}
  const story = [...essentials, ...latest].find((item) => item.id === id)
  return (
    story && {
      id,
      feed: { id: story.feedId },
      published_at: story.publishedAt,
      starred: story.starred,
      status: story.read ? "read" : "unread",
    }
  )
}

// A widget, notification or voice request already changed these stories on the server.
const applyOutsideChanges = ({ ids, read, starred }) => {
  if (typeof read === "boolean") {
    acceptEntriesStatus(ids.map((id) => knownEntry(id)).filter(Boolean), read ? "read" : "unread")
  }
  if (typeof starred === "boolean") {
    const byId = new Map(ids.map((id) => [id, { starred }]))
    const { activeContent } = contentState.get()
    if (byId.has(activeContent?.id)) {
      setActiveContent({ ...activeContent, starred })
    }
    setEntries((entries) => patchEntries(entries, byId))
  }
  if (!contentState.get().activeContent) {
    invalidateArticleList()
  }
}

const openLaunch = async (launch) => {
  const route = safeLaunchRoute(launch?.route)
  const action = safeLaunchAction(launch?.action)
  if (action === "listen") {
    const { default: listenToEssentials } = await import("./listen")
    await listenToEssentials()
  }
  if (!route && action !== "search") {
    return
  }
  const [path, query] = (route || "/all").split("?")
  const search = path === "/all" ? new URLSearchParams(query).get("search") : null
  closeModals()
  setActiveContent(null)
  // The address of a shared feed stays with its page; a search belongs to the list, not the URL.
  await router.navigate(path === "/subscribe" ? route : path)
  if (path.startsWith("/feed/")) {
    // The widget may know newer stories than the list left open here.
    invalidateArticleList()
  }
  if (search) {
    const revision = getDataSessionRevision()
    // The list clears the previous source's filter as it opens; the search starts after that.
    setTimeout(() => {
      if (revision === getDataSessionRevision()) {
        setFilterString(search)
      }
    }, 300)
  } else if (action === "search") {
    const { requestSearch } = await import("@/store/searchRequestState")
    requestSearch()
  }
}

const sendReading = (entry, text) =>
  callNative("setReading", {
    entryId: entry?.id ?? null,
    feedId: entry ? openedSource(router.state.location.pathname) : null,
    title: entry?.title ?? "",
    url: entry?.url ?? "",
    source: entry?.feed?.title ?? "",
    text,
  })

// Handoff and the assistant follow the open story. Its text goes a little later: stories only
// passed by are not worth reading through.
const syncReading = () => {
  let current = null
  let body = ""
  let timer = null
  contentState.listen(({ activeContent }) => {
    const id = activeContent?.id ?? null
    const content = activeContent?.content ?? ""
    if (id === current && content === body) {
      return
    }
    if (id !== current) {
      void sendReading(activeContent, "")
    }
    current = id
    body = content
    clearTimeout(timer)
    if (content) {
      timer = setTimeout(
        () => void sendReading(activeContent, plainStoryText(activeContent)),
        READING_TEXT_DELAY_MS,
      )
    }
  })
}

// The phone's own AI comes first in the app and the server stays one tap away. Settings kept from
// before it could be chosen say "server", so this is done once and never again.
const offerPhoneAi = () => {
  if (!phoneAiOfferedState.get()) {
    phoneAiOfferedState.set("1")
    updateSettings({ aiSummaryEngine: SUMMARY_ENGINE_DEVICE })
  }
}

const syncSummaryStyle = () => {
  let sent = ""
  settingsState.subscribe(({ aiSummaryFocus, aiSummaryLanguage, aiSummaryLength }) => {
    const style = {
      language: deviceLanguage(aiSummaryLanguage),
      length: aiSummaryLength,
      focus: aiSummaryFocus,
    }
    const next = JSON.stringify(style)
    if (next !== sent) {
      sent = next
      void callNative("setSummaryStyle", style)
    }
  })
}

const syncSystemBars = () => {
  let dark = null
  const update = () => {
    const next = document.documentElement.dataset.statusScrim !== "on"
    if (next !== dark) {
      dark = next
      void callNative("setAppearance", { dark })
    }
  }
  new MutationObserver(update).observe(document.documentElement, {
    attributeFilter: ["data-status-scrim"],
  })
  update()
}

// From Android 17 a server on the home network needs a permission. It is normally given when
// signing in; ask once more if the owner only reaches home later, and then load again.
const syncServerAccess = () => {
  let asked = false
  const check = async () => {
    const { server } = authState.get()
    if (asked || !server || document.visibilityState !== "visible") {
      return
    }
    const access = await callNative("prepareServer", {
      server,
      readerUrl: readerAddressState.get(),
    })
    asked ||= Boolean(access?.asked)
    if (access?.asked && access.status === "granted") {
      location.reload()
    }
  }
  void check()
  document.addEventListener("visibilitychange", () => void check())
}

const syncLastPlace = () => {
  const keep = () => {
    if (document.visibilityState === "hidden") {
      lastPlaceState.set(describePlace(router.state.location.pathname, Date.now()))
    }
  }
  document.addEventListener("visibilitychange", keep)
  authState.listen(() => lastPlaceState.set(""))
}

// A widget, link or notification says where to go; without one, go on with the story left open. Both
// phones may answer by the event before `takeLaunch`, which is then empty.
const syncLaunches = () => {
  let sentElsewhere = false
  onNative("launch", (launch) => {
    sentElsewhere = true
    void openLaunch(launch)
  })
  const openAtStart = async (launch) => {
    if (launch?.route || launch?.action) {
      await openLaunch(launch)
      return
    }
    // Any other address means that only the page was loaded again, and it is already in its place.
    if (router.state.location.pathname === "/" && isValidAuth(authState.get())) {
      await resumePlace(placeToResume(lastPlaceState.get(), Date.now()), {
        navigate: (...args) => router.navigate(...args),
        overruled: () => sentElsewhere,
      })
    }
  }
  void callNative("takeLaunch").then(openAtStart)
}

const startNativeSync = () => {
  syncSession()
  syncSources()
  syncOfflineChoice()
  syncServerAccess()
  syncChanges()
  syncReading()
  keepScreenOnWhileReading()
  syncLastPlace()
  offerPhoneAi()
  syncSummaryStyle()
  syncSystemBars()
  onNative("storiesChanged", applyOutsideChanges)
  onNative("speechState", (state) => {
    const previous = nativeSpeechState.get().status
    nativeSpeechState.set(state)
    if (previous === "idle" && state.status === "playing") {
      haptic("light")
    }
  })
  syncLaunches()
  void callNative("speechState").then((state) => state && nativeSpeechState.set(state))
  void callNative("addableItems").then((result) => addableItemsState.set(result?.kinds ?? []))
  onNative("intelligenceChanged", applyDeviceIntelligence)
  void refreshDeviceIntelligence()
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refreshDeviceIntelligence()
    }
  })
}

export default startNativeSync

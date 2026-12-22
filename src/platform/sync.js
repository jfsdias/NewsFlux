/** Keeps the phone's side (widgets, notifications, system bars, player) in step with the reader. */
import { callNative, haptic, onNative } from "./bridge"
import { refreshDeviceIntelligence } from "./device-intelligence"
import { publishedSnapshot, rememberSnapshot } from "./home-stories"
import { safeLaunchAction, safeLaunchRoute } from "./launch"
import { patchSnapshot } from "./snapshot"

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
import { getDataSessionRevision, unreadTotalState } from "@/store/dataState"
import { nativeSpeechState, readerAddressState } from "@/store/nativeAppState"
import isValidAuth from "@/utils/auth"
import { subscribeEntryStatusMutationEvents } from "@/utils/entry-status-mutation-events"
import { patchEntries } from "@/utils/fetched-content"

const PATCH_DELAY_MS = 800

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

// Stories read or saved anywhere in the reader change in the widgets too.
const syncChanges = () => {
  const changes = new Map()
  let timer = null
  const flush = () => {
    timer = null
    const snapshot = publishedSnapshot()
    const next = snapshot && patchSnapshot(snapshot, { changes, unread: unreadTotalState.get() })
    changes.clear()
    if (next) {
      rememberSnapshot(next)
      void callNative("publishSnapshot", next)
    }
  }
  const schedule = () => {
    timer ??= setTimeout(flush, PATCH_DELAY_MS)
  }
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

// A widget, notification or voice request already changed these stories on the server.
const applyOutsideChanges = ({ ids, read, starred }) => {
  const fields = {
    ...(typeof read === "boolean" && { status: read ? "read" : "unread" }),
    ...(typeof starred === "boolean" && { starred }),
  }
  const byId = new Map(ids.map((id) => [id, fields]))
  const { activeContent } = contentState.get()
  if (byId.has(activeContent?.id)) {
    setActiveContent({ ...activeContent, ...fields })
  }
  setEntries((entries) => patchEntries(entries, byId))
  if (!activeContent) {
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

// Handoff and the assistant follow the open story.
const syncReading = () => {
  let current = null
  const send = ({ activeContent }) => {
    const id = activeContent?.id ?? null
    if (id !== current) {
      current = id
      void callNative("setReading", {
        entryId: id,
        title: activeContent?.title ?? "",
        url: activeContent?.url ?? "",
      })
    }
  }
  contentState.listen(send)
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

const startNativeSync = () => {
  syncSession()
  syncServerAccess()
  syncChanges()
  syncReading()
  syncSystemBars()
  onNative("storiesChanged", applyOutsideChanges)
  onNative("launch", (launch) => void openLaunch(launch))
  onNative("speechState", (state) => {
    const previous = nativeSpeechState.get().status
    nativeSpeechState.set(state)
    if (previous === "idle" && state.status === "playing") {
      haptic("light")
    }
  })
  void callNative("takeLaunch").then(openLaunch)
  void callNative("speechState").then((state) => state && nativeSpeechState.set(state))
  void refreshDeviceIntelligence()
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refreshDeviceIntelligence()
    }
  })
}

export default startNativeSync

// Leaving a tab and coming back to it finds the same list at the same height (`@/utils/tab-place`).
// A story is the anchor, as when the phone folds (`@/utils/fold-place`).

import { useStore } from "@nanostores/react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import {
  contentState,
  setActiveContent,
  setArticleListSource,
  setIsArticleLoading,
} from "@/store/contentState"
import { dataState, getDataSessionRevision } from "@/store/dataState"
import { settingsState, syncStarredStatus } from "@/store/settingsState"
import { pendingSmartViewState } from "@/store/smartViewsState"
import { createArticleListSourceIdentityKey } from "@/utils/article-list-filter-scope"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import { createEditorialLayoutSession } from "@/utils/editorial-layout"
import { createMagazineSession } from "@/utils/feed-magazine"
import layOutPages, { createFoldPagesSession } from "@/utils/fold-pages"
import { notePlace, putBack } from "@/utils/fold-place"
import { announcePageScroll, SCROLL_INPUTS } from "@/utils/page-scroll"
import { TAB_TOP_EVENT } from "@/utils/tab-navigation"
import { tabPlaces } from "@/utils/tab-place"

// Long enough for late pictures and pills to take their room.
const HOLD_FRAMES = 36

// What of the content store is the list itself.
const SNAPSHOT_FIELDS = [
  "articleListSnapshotIdentity",
  "articleListUpdatedAt",
  "entries",
  "filterDate",
  "filterString",
  "hasSkipped",
  "homePaginationBoundary",
  "isHomeSnapshotOffline",
  "listDay",
  "loadMoreVisible",
  "searchStatus",
  "temporalPaginationState",
  "total",
]

// What composes a list's modules and pages: a list taken back keeps the one it was left with.
const createListSessions = () => ({
  editorial: createEditorialLayoutSession(),
  magazine: createMagazineSession(),
  foldPages: createFoldPagesSession(layOutPages),
})

// What one visit knows. Not React state, so it is read and written by name: effects change it, and
// render never reads it.
const createVisit = (fields) => ({
  get: (name) => fields[name],
  set: (changes) => Object.assign(fields, changes),
})

// The story at the top of the reading area and its height; the scroll alone where no headline is
// whole on screen; null at the very top.
const readPlace = (scroller) => {
  if (!scroller || scroller.scrollTop < 1) {
    return null
  }
  const size = { height: globalThis.innerHeight, width: globalThis.innerWidth }
  return notePlace(scroller, null, { ...size, scopeKey: "tab" }) ?? { top: scroller.scrollTop }
}

const getSourceKey = ({ infoFrom, infoId }) =>
  createArticleListSourceIdentityKey({ from: infoFrom, id: infoId })

const getRequestKey = (content, info, sessionRevision) =>
  createArticleListRequestKey({
    content,
    info,
    sessionRevision,
    settings: settingsState.get(),
  })

/**
 * The list of one source, for its visit: kept when the reader leaves and taken back on return. The
 * loader (`useArticleList`) and the screens read what the visit says.
 */
const useArticleTabPlace = ({ source, sourceId, sessionRevision, scrollerRef }) => {
  const [visit, sessions] = useMemo(() => {
    const own = createListSessions()
    const fields = {
      info: { from: source, id: sourceId },
      // Another account starts a visit of its own.
      sessionRevision,
      // The list on screen: the request it answers, and when (`tabPlaces.stamp`).
      loaded: null,
      // The request of a list taken back: it is not asked for again.
      resumedKey: null,
      place: null,
      home: null,
      sessions: own,
    }
    return [createVisit(fields), own]
  }, [sessionRevision, source, sourceId])
  // What the screens draw from, once a kept list is back.
  const [resumed, setResumed] = useState(
    /** @type {{ visit: object, isBack: boolean, sessions: typeof sessions } | null} */ (null),
  )

  useLayoutEffect(() => {
    const info = visit.get("info")
    const key = createArticleListSourceIdentityKey(info)
    // Before the request is compared: Saved opens with a status of its own.
    syncStarredStatus(info.from)
    const previous = contentState.get()
    setArticleListSource(info)
    if (getSourceKey(previous) !== key) {
      setIsArticleLoading(false)
      if (previous.activeContent) {
        setActiveContent(null)
      }
    }

    const content = contentState.get()
    const kept = tabPlaces.take(key, {
      sessionRevision,
      requestKeyOf: (snapshot) => getRequestKey({ ...content, ...snapshot }, info, sessionRevision),
    })
    // A saved view that is opening makes a list of its own.
    if (kept && !pendingSmartViewState.get()) {
      const revision = content.articleListSnapshotRevision + 1
      const temporal = kept.snapshot.temporalPaginationState
      contentState.set({
        ...content,
        ...kept.snapshot,
        articleListError: false,
        articleListErrorCategory: null,
        articleListSnapshotRevision: revision,
        isArticleListReady: true,
        loadMoreError: false,
        temporalPaginationState: temporal && { ...temporal, snapshotRevision: revision },
      })
      visit.set({
        loaded: { requestKey: kept.requestKey, stamp: tabPlaces.stamp() },
        resumedKey: kept.requestKey,
        place: kept.place,
        home: kept.home,
        sessions: kept.sessions,
      })
      // One more render, once: the store is already the kept list.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResumed({ visit, isBack: Boolean(kept.place), sessions: kept.sessions })
    }

    const scroller = scrollerRef
    return () => {
      const left = contentState.get()
      const loaded = visit.get("loaded")
      // Catch up is a walk through stories, not a list to come back to.
      if (
        info.from === "morning" ||
        !loaded ||
        !left.isArticleListReady ||
        left.articleListError ||
        sessionRevision !== getDataSessionRevision() ||
        getSourceKey(left) !== key ||
        loaded.requestKey !== getRequestKey(left, info, sessionRevision)
      ) {
        return
      }
      // Read here, while the rows are still on the page.
      const place = readPlace(scroller.current)
      // Left at its top, a list has no place to keep: it comes back with what is new. Home has a
      // rule of its own for that, its edition (`tabPlaces.peek`).
      if (!place && info.from !== "home") {
        return
      }
      tabPlaces.keep(key, {
        ...loaded,
        sessionRevision,
        from: info.from,
        snapshot: Object.fromEntries(SNAPSHOT_FIELDS.map((field) => [field, left[field]])),
        place,
        home: visit.get("home"),
        sessions: visit.get("sessions"),
      })
    }
  }, [scrollerRef, sessionRevision, visit])

  const isResumed = resumed?.visit === visit
  return {
    visit,
    isBack: isResumed && resumed.isBack,
    sessions: isResumed ? resumed.sessions : sessions,
  }
}

/** A tap on the tab one is on takes the page's list to its top, at once. */
export const useTabTop = (scrollerRef) => {
  useEffect(() => {
    const toTop = (event) => {
      const scroller = scrollerRef.current
      if (!scroller) {
        return
      }
      event.preventDefault()
      if (scroller.scrollTop) {
        announcePageScroll(scroller)
        scroller.scrollTo({ top: 0, behavior: "instant" })
      }
    }
    globalThis.addEventListener(TAB_TOP_EVENT, toTop)
    return () => globalThis.removeEventListener(TAB_TOP_EVENT, toTop)
  }, [scrollerRef])
}

// Keeps the place for some frames, or until the reader touches the page. Returns what ends it.
const holdPagePlace = (scroller, place) => {
  const held = { ...place }
  let frame = 0
  let frames = 0
  let isOver = false
  const stop = () => {
    isOver = true
    globalThis.cancelAnimationFrame(frame)
    for (const input of SCROLL_INPUTS) {
      scroller.removeEventListener(input, stop)
    }
  }
  const put = () => {
    if (held.entryId === undefined || !putBack(scroller, held)) {
      announcePageScroll(scroller)
      scroller.scrollTop = held.top
    }
  }
  const step = () => {
    put()
    frames += 1
    if (frames < HOLD_FRAMES) {
      frame = globalThis.requestAnimationFrame(step)
    } else {
      stop()
    }
  }
  for (const input of SCROLL_INPUTS) {
    scroller.addEventListener(input, stop, { passive: true })
  }
  step()
  // The cards measure their summaries as they mount and may grow right after this commit: the place
  // is put back after that too, and not only on the next frame.
  globalThis.queueMicrotask(() => {
    if (!isOver) {
      put()
    }
  })
  return stop
}

/** For a page that lays out all its rows (Home, Sources, Highlights): puts the visit's place back. */
export const usePagePlace = ({ scrollerRef, ready, visit }) => {
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    const place = ready ? visit.get("place") : null
    if (!scroller || !place) {
      return
    }
    visit.set({ place: null })
    return holdPagePlace(scroller, place)
  }, [ready, scrollerRef, visit])
}

/** What a directory page showed when it was left: its search and filters, for their first value. */
export const getKeptView = (key) =>
  tabPlaces.peek(key, { sessionRevision: getDataSessionRevision() })?.view

/** Sources and Highlights: keeps `view` and the place, and answers a tap on their own tab. */
export const useDirectoryTabPlace = ({ key, scrollerRef, ready, view }) => {
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const visit = useMemo(() => createVisit({ place: null, sessionRevision }), [sessionRevision])
  const viewRef = useRef(view)

  useLayoutEffect(() => {
    viewRef.current = view
  })

  useLayoutEffect(() => {
    visit.set({ place: tabPlaces.take(key, { sessionRevision })?.place ?? null })
    const scroller = scrollerRef.current
    return () => {
      if (sessionRevision === getDataSessionRevision()) {
        const place = readPlace(scroller)
        tabPlaces.keep(key, { sessionRevision, place, view: viewRef.current })
      }
    }
  }, [key, scrollerRef, sessionRevision, visit])

  usePagePlace({ scrollerRef, ready, visit })
  useTabTop(scrollerRef)
}

export default useArticleTabPlace

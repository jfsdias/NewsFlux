import { useStore } from "@nanostores/react"
import { useEffect, useMemo, useRef, useState } from "react"

import HomeCategorySections from "./HomeCategorySections"
import HomeEssentials from "./HomeEssentials"
import HomeHighlights from "./HomeHighlights"
import HomePanorama from "./HomePanorama"
import HomeRecent from "./HomeRecent"
import HomeStates from "./HomeStates"

import { getHomeRecentReadEntries, getStarredEntries } from "@/apis"
import LoadMoreSentinel from "@/components/Article/LoadMoreSentinel"
import SearchAndSortBar from "@/components/Article/SearchAndSortBar"
import MutedNotice from "@/components/Mutes/MutedNotice"
import SkippedNotice from "@/components/SkippedNotice"
import AdaptiveScrollArea from "@/components/ui/AdaptiveScrollArea"
import useArticleCardActivation from "@/hooks/useArticleCardActivation"
import useHomeEssentialsModel from "@/hooks/useHomeEssentialsModel"
import useHomePanorama from "@/hooks/useHomePanorama"
import useHomeReaderProjectionPublisher from "@/hooks/useHomeReaderProjectionPublisher"
import useHomeScrolled from "@/hooks/useHomeScrolled"
import { polyglotState } from "@/hooks/useLanguage"
import useReadOnScroll from "@/hooks/useReadOnScroll"
import { publishHomeStories } from "@/platform/home-stories"
import { contentState, mutedProjectionState } from "@/store/contentState"
import {
  catalogFeedsByIdState,
  dataState,
  getDataSessionRevision,
  globallyHiddenFeedIdsState,
  unreadTotalState,
} from "@/store/dataState"
import { homeEssentialsEnabledState } from "@/store/homeEssentialsState"
import { homeIdentityState } from "@/store/homePageState"
import { muteClockState, muteScopeState, muteState } from "@/store/muteState"
import { settingsState } from "@/store/settingsState"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import prepareEntry from "@/utils/entry-presentation"
import { subscribeEntryStatusMutationEvents } from "@/utils/entry-status-mutation-events"
import {
  composeHomeSections,
  createEssentialsSnapshot,
  withHiddenOthers,
  withRecentReadEntries,
} from "@/utils/home-composition"
import {
  appendHomeSessionEntries,
  createHomeEditorialSession,
  createHomeSessionKey,
  hasHomeEditorialCompositionChanged,
  projectHomeSession,
  transitionHomeSession,
} from "@/utils/home-editorial-session"
import { getHomeIdentityKey } from "@/utils/home-page"
import { PANORAMA_MIN_OUTLETS, pickPanorama, pickRepresentative } from "@/utils/home-panorama"
import {
  HOME_PERSONALIZATION_FRESHNESS_WINDOW,
  HOME_STARRED_PROFILE_LIMIT,
} from "@/utils/home-personalization-constants"
import {
  commitHomePersonalizationSnapshot,
  createHomePersonalizationGeneration,
  failHomePersonalizationProfile,
  failHomePersonalizationSnapshot,
  invalidateHomePersonalizationGeneration,
  resolveHomePersonalizationProfile,
} from "@/utils/home-personalization-generation"
import { createHomePersonalizationProfile } from "@/utils/home-personalization-profile"
import { projectHomePersonalization } from "@/utils/home-personalization-projection"
import { HOME_RESUME_COALESCE_MS, shouldRefreshHomeOnResume } from "@/utils/home-resume-refresh"
import { partitionMutedEntries } from "@/utils/mutes"
import { countOutlets } from "@/utils/story-outlets"

import "./HomeEditorial.css"

const getVisibleEntries = () => mutedProjectionState.get().visible

const currentHomeSessionKey = () => {
  const { pageSize, showHiddenFeeds } = settingsState.get()
  return createHomeSessionKey({
    identityKey: getHomeIdentityKey(homeIdentityState.get()),
    pageSize,
    showHiddenFeeds,
    sessionRevision: getDataSessionRevision(),
  })
}

const EMPTY_ENTRIES = Object.freeze(/** @type {import("@/app-types").Entry[]} */ ([]))

const HomeEditorial = ({
  cardsRef,
  entryListRef,
  getEntries,
  handleEntryClick,
  onReaderProjectionChange,
  refreshArticleList,
  retryArticleList,
}) => {
  const { articleListError, isArticleListReady, loadMoreVisible, total } = useStore(contentState, {
    keys: ["articleListError", "isArticleListReady", "loadMoreVisible", "total"],
  })
  // Muted entries are hidden here and when a session is built, so a mute never becomes a highlight.
  const { visible: entries } = useStore(mutedProjectionState)
  const { polyglot } = useStore(polyglotState)
  const articleActivation = useArticleCardActivation(handleEntryClick)
  const { observeRead } = useReadOnScroll(cardsRef)
  const identity = useStore(homeIdentityState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const { pageSize, showHiddenFeeds, homePanorama } = useStore(settingsState, {
    keys: ["pageSize", "showHiddenFeeds", "homePanorama"],
  })
  const requestKey = createHomeSessionKey({
    identityKey: getHomeIdentityKey(identity),
    pageSize,
    showHiddenFeeds,
    sessionRevision,
  })
  const [session, setSession] = useState(null)
  const generationRef = useRef(null)
  const generationIdRef = useRef(0)
  const committedProjectionRef = useRef(null)
  const rootRef = useRef(null)
  // The header above Home shows a separator only while content scrolls under it.
  const scrolled = useHomeScrolled(rootRef, cardsRef)

  useEffect(() => {
    let disposed = false
    // Entries read in the Essentials window, requested once per Home snapshot (the first load and
    // each refresh) next to the list request. Essentials candidates only: Home renders as soon as
    // the main list arrives and merges recent read entries into Essentials if they settle afterwards.
    let recentRead = null
    const getCanonicalRequestKey = () =>
      createArticleListRequestKey({
        content: contentState.get(),
        settings: settingsState.get(),
        info: { from: "home", id: "" },
        sessionRevision: getDataSessionRevision(),
      })
    const currentContext = (generation) => ({
      generationId: generation.generationId,
      requestKey: generation.requestKey,
      canonicalRequestKey: generation.canonicalRequestKey,
      identityKey: generation.identityKey,
      sessionRevision: generation.sessionRevision,
    })
    const isCurrentGeneration = (generation) =>
      !disposed &&
      generationRef.current?.generationId === generation.generationId &&
      generation.requestKey === currentHomeSessionKey() &&
      generation.canonicalRequestKey === getCanonicalRequestKey() &&
      generation.identityKey === getHomeIdentityKey(homeIdentityState.get()) &&
      generation.sessionRevision === getDataSessionRevision()

    const startGeneration = (content, canonicalRequestKey) => {
      const identityKey = getHomeIdentityKey(homeIdentityState.get())
      const sessionRevision = getDataSessionRevision()
      const generation = createHomePersonalizationGeneration({
        generationId: ++generationIdRef.current,
        requestKey,
        canonicalRequestKey,
        identityKey,
        sessionRevision,
        targetSnapshotRevision: content.isArticleListReady
          ? content.articleListSnapshotRevision
          : content.articleListSnapshotRevision + 1,
        previousProjection: committedProjectionRef.current,
      })
      generationRef.current = generation

      getStarredEntries(null, {
        limit: HOME_STARRED_PROFILE_LIMIT,
        direction: "desc",
        filterDate: null,
      })
        .then((response) => {
          if (!isCurrentGeneration(generation) || !Array.isArray(response?.entries)) {
            return null
          }
          const { current } = generationRef
          const { entries: starredEntries } = response
          const nextGeneration = resolveHomePersonalizationProfile(current, {
            ...currentContext(current),
            profile: createHomePersonalizationProfile({
              entries: starredEntries,
              hiddenFeedIds: globallyHiddenFeedIdsState.get(),
            }),
          })
          generationRef.current = nextGeneration
          return nextGeneration
        })
        .catch(() => {
          if (!isCurrentGeneration(generation)) {
            return null
          }
          const { current } = generationRef
          const failedGeneration = failHomePersonalizationProfile(current, currentContext(current))
          generationRef.current = failedGeneration
          return failedGeneration
        })

      return generation
    }

    const requestRecentRead = (snapshotRevision) => {
      if (recentRead?.snapshotRevision === snapshotRevision) {
        return
      }
      // Essentials off: nothing ranks read entries, so nothing is requested.
      const request = {
        snapshotRevision,
        entries: homeEssentialsEnabledState.get() ? null : EMPTY_ENTRIES,
      }
      recentRead = request
      if (request.entries !== null) {
        return
      }
      void getHomeRecentReadEntries()
        .then((response) =>
          Array.isArray(response?.entries)
            ? response.entries.map((entry) => prepareEntry(entry))
            : [],
        )
        .catch(() => [])
        .then((entries) => {
          if (disposed || recentRead !== request || request.entries !== null) {
            return null
          }
          request.entries = entries
          if (entries.length > 0) {
            setSession((previous) => {
              if (
                previous?.requestKey !== requestKey ||
                previous.snapshotRevision !== request.snapshotRevision
              ) {
                return previous
              }
              return {
                ...previous,
                essentialsSnapshot: createEssentialsSnapshot({
                  entries: previous.essentialsSnapshot?.entries ?? getVisibleEntries(),
                  now: previous.essentialsSnapshot?.now ?? Date.now(),
                  readEntries: entries,
                }),
              }
            })
          }
          refreshSession()
          return null
        })
    }
    // The read entries resolved so far for a loaded snapshot, falling back to EMPTY_ENTRIES while
    // still in flight so Home never blocks initial rendering on them.
    const recentReadFor = (snapshotRevision) => {
      if (recentRead?.snapshotRevision !== snapshotRevision) {
        requestRecentRead(snapshotRevision)
      }
      return recentRead.entries ?? EMPTY_ENTRIES
    }

    const commitSnapshot = (generation, content, readEntries) => {
      if (
        !isCurrentGeneration(generation) ||
        content.articleListSnapshotRevision !== generation.targetSnapshotRevision
      ) {
        return
      }

      const baselineSession = createHomeEditorialSession({
        requestKey,
        sessionRevision: generation.sessionRevision,
        entries: getVisibleEntries(),
        scrollRoot: entryListRef.current?.contentWrapperEl ?? entryListRef.current?.el ?? null,
      })
      const baselineProjection = projectHomeSession(baselineSession, getVisibleEntries())
      const personalizedProjection =
        generationRef.current.profileStatus === "ready"
          ? projectHomePersonalization({
              entries: getVisibleEntries(),
              baselineHighlightIds: baselineProjection.highlightIds,
              baselineRecentIds: baselineProjection.recentIds,
              profile: generationRef.current.profile,
              freshnessWindow: HOME_PERSONALIZATION_FRESHNESS_WINDOW,
            })
          : baselineProjection
      const personalizedSession = createHomeEditorialSession({
        requestKey,
        sessionRevision: generation.sessionRevision,
        entries: getVisibleEntries(),
        initialProjection: personalizedProjection,
      })
      const personalizedFinalProjection = projectHomeSession(
        personalizedSession,
        getVisibleEntries(),
      )
      const disclosureVisible = hasHomeEditorialCompositionChanged(
        baselineProjection,
        personalizedFinalProjection,
      )
      const committed = commitHomePersonalizationSnapshot(generationRef.current, {
        ...currentContext(generation),
        baselineProjection,
        personalizedProjection,
        disclosureVisible,
      })
      if (!committed.committed) {
        return
      }

      generationRef.current = committed.generation
      committedProjectionRef.current = committed.projection
      setSession({
        ...createHomeEditorialSession({
          requestKey,
          sessionRevision: generation.sessionRevision,
          entries: getVisibleEntries(),
          initialProjection: committed.generation.projectionApplied
            ? committed.projection
            : undefined,
          projectionApplied: committed.generation.projectionApplied,
          disclosureVisible: committed.generation.disclosureVisible,
          scrollRoot: entryListRef.current?.contentWrapperEl ?? entryListRef.current?.el ?? null,
        }),
        latestRevision: content.articleListSnapshotRevision,
        snapshotRevision: content.articleListSnapshotRevision,
        // Essentials ranks this snapshot until the next refresh (no clock, no re-rank on scroll).
        essentialsSnapshot: createEssentialsSnapshot({
          entries: getVisibleEntries(),
          now: Date.now(),
          readEntries,
        }),
        // The starred-entries profile also feeds the Essentials score (only when it was ready).
        profile:
          committed.generation.profileStatus === "ready" ? committed.generation.profile : null,
      })
    }

    const refreshSession = () => {
      if (disposed || requestKey !== currentHomeSessionKey()) {
        return
      }
      const content = contentState.get()
      if (content.infoFrom !== "home") {
        return
      }
      // A snapshot on its way (first load or refresh) gets its read entries requested alongside.
      if (!content.isArticleListReady) {
        requestRecentRead(content.articleListSnapshotRevision + 1)
      }
      const loadedSnapshot = content.isArticleListReady && !content.articleListError
      const readEntries = loadedSnapshot ? recentReadFor(content.articleListSnapshotRevision) : null
      setSession((previous) => {
        if (previous?.requestKey !== requestKey) {
          return previous
        }
        if (previous.snapshotRevision !== content.articleListSnapshotRevision) {
          if (!loadedSnapshot) {
            return previous
          }
          return {
            ...appendHomeSessionEntries(previous, getVisibleEntries()),
            snapshotRevision: content.articleListSnapshotRevision,
            essentialsSnapshot: createEssentialsSnapshot({
              entries: getVisibleEntries(),
              now: Date.now(),
              readEntries: readEntries ?? EMPTY_ENTRIES,
            }),
          }
        }
        return appendHomeSessionEntries(previous, getVisibleEntries())
      })

      const canonicalRequestKey = getCanonicalRequestKey()
      let generation = generationRef.current
      const requestChanged =
        generation?.status === "pending" && generation.canonicalRequestKey !== canonicalRequestKey

      if (requestChanged) {
        generationRef.current = invalidateHomePersonalizationGeneration(generation)
        generation = generationRef.current
      }

      const generationMatchesSession =
        generation?.requestKey === requestKey &&
        generation.canonicalRequestKey === canonicalRequestKey &&
        generation.identityKey === getHomeIdentityKey(homeIdentityState.get()) &&
        generation.sessionRevision === getDataSessionRevision()
      const hasCommittedHomeSession =
        generationMatchesSession &&
        generation.status === "committed" &&
        committedProjectionRef.current != null

      if (
        !content.isArticleListReady &&
        (!generation ||
          (generation.status !== "pending" && !hasCommittedHomeSession) ||
          requestChanged)
      ) {
        generation = startGeneration(content, canonicalRequestKey)
      } else if (
        content.isArticleListReady &&
        !content.articleListError &&
        content.articleListSnapshotRevision > 0 &&
        (!generation || (generation.status !== "pending" && !generationMatchesSession))
      ) {
        generation = startGeneration(content, canonicalRequestKey)
      }

      if (!generation || generation.status !== "pending") {
        return
      }
      if (content.isArticleListReady && content.articleListError) {
        generationRef.current = failHomePersonalizationSnapshot(
          generation,
          currentContext(generation),
        )
        return
      }
      if (content.isArticleListReady) {
        commitSnapshot(generation, content, readEntries ?? EMPTY_ENTRIES)
      }
    }
    const unsubscribe = contentState.listen(refreshSession)
    queueMicrotask(refreshSession)
    return () => {
      disposed = true
      unsubscribe()
      if (generationRef.current?.status === "pending") {
        generationRef.current = invalidateHomePersonalizationGeneration(generationRef.current)
      }
    }
  }, [entryListRef, requestKey])

  useEffect(() => {
    let wasBlurred = false
    let wasHidden = document.visibilityState === "hidden"
    let wasOffline = navigator.onLine === false
    let refreshTimer = null
    let refreshOnline = false
    let lastRefreshAt = Number.NEGATIVE_INFINITY
    // When the current Home list arrived: Home opening counts, so a return right after it (a tab
    // opened in the background, a password prompt) does not load everything a second time.
    let loaded = { revision: contentState.get().articleListSnapshotRevision, at: Date.now() }
    const unsubscribeLoaded = contentState.listen(({ articleListSnapshotRevision }) => {
      if (articleListSnapshotRevision !== loaded.revision) {
        loaded = { revision: articleListSnapshotRevision, at: Date.now() }
      }
    })

    const canRefreshHome = () => {
      const content = contentState.get()
      return content.infoFrom === "home" && !content.activeContent && content.isArticleListReady
    }
    const scheduleRefresh = ({ online = false } = {}) => {
      if (refreshTimer !== null) {
        globalThis.clearTimeout(refreshTimer)
      }
      refreshOnline ||= online
      refreshTimer = globalThis.setTimeout(() => {
        refreshTimer = null
        const now = Date.now()
        const fromOnline = refreshOnline
        refreshOnline = false
        if (
          !canRefreshHome() ||
          navigator.onLine === false ||
          !shouldRefreshHomeOnResume({
            now,
            lastRefreshAt,
            loadedAt: loaded.at,
            online: fromOnline,
          })
        ) {
          return
        }
        lastRefreshAt = now
        void refreshArticleList?.()
      }, HOME_RESUME_COALESCE_MS)
    }
    const handleResume = () => {
      if (document.visibilityState === "hidden" || (!wasBlurred && !wasHidden)) {
        return
      }
      wasBlurred = false
      wasHidden = false
      scheduleRefresh()
    }
    const handleBlur = () => {
      wasBlurred = true
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        wasHidden = true
        return
      }
      handleResume()
    }
    const handleOffline = () => {
      wasOffline = true
    }
    const handleOnline = () => {
      if (!wasOffline) {
        return
      }
      wasOffline = false
      scheduleRefresh({ online: true })
    }

    globalThis.addEventListener("blur", handleBlur)
    globalThis.addEventListener("focus", handleResume)
    globalThis.addEventListener("offline", handleOffline)
    globalThis.addEventListener("online", handleOnline)
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      if (refreshTimer !== null) {
        globalThis.clearTimeout(refreshTimer)
      }
      unsubscribeLoaded()
      globalThis.removeEventListener("blur", handleBlur)
      globalThis.removeEventListener("focus", handleResume)
      globalThis.removeEventListener("offline", handleOffline)
      globalThis.removeEventListener("online", handleOnline)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [refreshArticleList])

  useEffect(
    () =>
      subscribeEntryStatusMutationEvents((event) => {
        if (requestKey !== currentHomeSessionKey()) {
          return
        }
        setSession((previous) => {
          if (previous?.requestKey !== requestKey) {
            return previous
          }
          return transitionHomeSession(previous, event, getVisibleEntries())
        })
      }),
    [requestKey],
  )

  const activeSession = session?.requestKey === requestKey ? session : null
  const projection = useMemo(
    () => (activeSession ? projectHomeSession(activeSession, entries) : null),
    [activeSession, entries],
  )
  const essentialsEnabled = useStore(homeEssentialsEnabledState)
  // Essentials also ranks the entries read in its window (fetched with the snapshot, mutes applied
  // like everywhere on Home); Highlights, lanes and Latest stay with the unread list.
  const recentReadEntries = activeSession?.essentialsSnapshot?.readEntries ?? EMPTY_ENTRIES
  const mutes = useStore(muteState)
  const muteScope = useStore(muteScopeState)
  const muteClock = useStore(muteClockState)
  const essentialsEntries = useMemo(
    () =>
      withRecentReadEntries(
        entries,
        partitionMutedEntries(recentReadEntries, mutes, { now: muteClock, scope: muteScope })
          .visible,
      ),
    [entries, recentReadEntries, mutes, muteClock, muteScope],
  )
  const essentialsModel = useHomeEssentialsModel({
    enabled: essentialsEnabled,
    entries: essentialsEntries,
    profile: activeSession?.profile ?? null,
    sessionKey: requestKey,
    snapshot: activeSession?.essentialsSnapshot,
  })
  // Owner decision: a story appears once on Home. Essentials keeps its stories; Highlights, lanes
  // and Recent drop them and collapse copies and same-story articles into one row. Composed only
  // when its inputs change, not on every render.
  const {
    groups,
    items: essentialItems,
    grouping,
    removeDuplicates,
    excludedEntryIds,
  } = essentialsModel
  const essentialsIds = useMemo(
    () => (essentialsEnabled ? essentialItems.map(({ entry }) => entry.id) : []),
    [essentialsEnabled, essentialItems],
  )
  // The panorama band (NF-0906): on with both "Home panorama" and "Group stories". Its key changes
  // with every loaded Home snapshot (pull to refresh, resume), so each one loads again — and nothing
  // starts before a snapshot is loaded. Focus on one source, preferences and affinity never touch it.
  // `atTop` is the reader's position: no jumping while a new load runs.
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  const panoramaSnapshotKey = activeSession
    ? `${requestKey}#${activeSession.snapshotRevision}`
    : null
  const panoramaCandidates = useHomePanorama({
    enabled: homePanorama === true && grouping === true,
    snapshotKey: panoramaSnapshotKey,
    atTop: !scrolled,
  })
  const liveEntryById = useMemo(
    () => new Map(entries.map((entry) => [String(entry.id), entry])),
    [entries],
  )
  // Mutes apply at render time, with the same mutes, clock and scope as Essentials: a story that
  // falls under three outlets because of a mute leaves. A member that is a loaded entry is
  // replaced by the live one; a member without a feed gets the catalog feed. A mute can hide the
  // representative: the representative is then again the newest member with a headline that is
  // not thin — no such member, no story — so the id always stays among the entries.
  const panoramaView = useMemo(() => {
    if (panoramaCandidates.length === 0) {
      return panoramaCandidates
    }
    const next = []
    for (const candidate of panoramaCandidates) {
      const { visible } = partitionMutedEntries(candidate.entries, mutes, {
        now: muteClock,
        scope: muteScope,
      })
      const members = visible.map((row) => {
        const member = liveEntryById.get(String(row.id)) ?? row
        if (member.feed != null) {
          return member
        }
        const catalogFeed = catalogFeedsById.get(String(member.feed_id ?? member.feed?.id))
        return catalogFeed ? { ...member, feed: catalogFeed } : member
      })
      if (
        countOutlets(
          members.map((member) => ({
            siteUrl: member.feed?.site_url,
            feedId: member.feed_id ?? member.feed?.id,
          })),
        ) < PANORAMA_MIN_OUTLETS
      ) {
        continue
      }
      const representative = pickRepresentative(members)
      if (!representative) {
        continue
      }
      next.push({
        ...candidate,
        id: representative.id,
        entries: [representative, ...members.filter((member) => member !== representative)],
      })
    }
    return next
  }, [panoramaCandidates, mutes, muteClock, muteScope, liveEntryById, catalogFeedsById])
  // A story appears once on Home: a candidate the Essentials already shows (by id or by a
  // linked headline) is left out; with Essentials off nothing is shown. Split members leave their
  // story.
  const shownPanoramaEntries = useMemo(
    () =>
      essentialsEnabled ? essentialItems.flatMap(({ entry, others }) => [entry, ...others]) : [],
    [essentialsEnabled, essentialItems],
  )
  const panoramaStories = useMemo(
    () => pickPanorama(panoramaView, { shownEntries: shownPanoramaEntries, excludedEntryIds }),
    [panoramaView, shownPanoramaEntries, excludedEntryIds],
  )
  const composition = useMemo(
    () =>
      projection
        ? composeHomeSections({
            projection,
            entries,
            groups,
            duplicateOption: removeDuplicates,
            essentialsIds,
            excludedEntryIds,
            panoramaStories: panoramaStories.map(({ id, entries: members }) => ({
              id,
              entryIds: members.map((member) => member.id),
            })),
          })
        : null,
    [
      projection,
      entries,
      groups,
      removeDuplicates,
      essentialsIds,
      excludedEntryIds,
      panoramaStories,
    ],
  )
  // Copies hidden under an Essential join its "+N" list, so every hidden article stays reachable.
  const essentialsItemsView = useMemo(
    () => (composition ? withHiddenOthers(essentialItems, composition.othersById) : essentialItems),
    [composition, essentialItems],
  )
  const essentialsView =
    essentialsItemsView === essentialItems
      ? essentialsModel
      : { ...essentialsModel, items: essentialsItemsView }
  const unreadTotal = useStore(unreadTotalState)
  // The phone app's widgets, notifications and "Listen" show these same stories.
  useEffect(() => {
    if (!projection) {
      return
    }
    const timer = setTimeout(
      () =>
        publishHomeStories({
          essentials: essentialItems.map(({ entry }) => entry),
          entries,
          unread: unreadTotal,
        }),
      1000,
    )
    return () => clearTimeout(timer)
  }, [projection, essentialItems, entries, unreadTotal])
  // The band's representatives that are loaded entries go right after the Essentials in the
  // reader's order; entries that are not loaded are left out.
  const panoramaReaderIds = useMemo(
    () => panoramaStories.flatMap(({ id }) => (liveEntryById.has(String(id)) ? [id] : [])),
    [panoramaStories, liveEntryById],
  )
  const nextReaderProjection = composition
    ? {
        requestKey: createArticleListRequestKey({
          content: contentState.get(),
          settings: settingsState.get(),
          info: { from: "home", id: "" },
          sessionRevision: getDataSessionRevision(),
        }),
        sessionRevision,
        highlightIds: [...essentialsIds, ...panoramaReaderIds, ...composition.highlightIds],
        recentIds: composition.readerRecentIds,
      }
    : null
  useHomeReaderProjectionPublisher(nextReaderProjection, onReaderProjectionChange)
  const hasProjectedEntries =
    projection?.highlightIds.some((id) => id != null) || projection?.recentIds.length > 0
  const isZeroUnread = Boolean(activeSession && total === 0 && !hasProjectedEntries)
  // Still loading until the first session commits.
  const isInitialLoading = !activeSession && !(isArticleListReady && articleListError)
  const isInitialError = !activeSession && isArticleListReady && articleListError
  return (
    <div
      ref={rootRef}
      aria-busy={isInitialLoading}
      className={`home-editorial${scrolled ? " home-editorial-scrolled" : ""}`}
    >
      <SearchAndSortBar fullWidth homeMode />
      <MutedNotice />
      <AdaptiveScrollArea
        ref={entryListRef}
        className="home-editorial-scroll"
        scrollableNodeProps={{ ref: cardsRef, tabIndex: -1 }}
        style={{ height: "100%" }}
      >
        <div className="home-editorial-content">
          {isInitialLoading && <HomeStates.Loading />}
          {isInitialError && <HomeStates initialError retryArticleList={retryArticleList} />}
          {projection && !isZeroUnread && (
            <>
              <SkippedNotice />
              <HomeEssentials
                key={requestKey}
                articleActivation={articleActivation}
                entries={entries}
                model={essentialsView}
                polyglot={polyglot}
                personalizationNote={
                  activeSession.disclosureVisible
                    ? polyglot.t("home_page.personalization_info")
                    : null
                }
              />
              <HomePanorama
                articleActivation={articleActivation}
                liveEntryById={liveEntryById}
                othersById={composition.othersById}
                polyglot={polyglot}
                stories={panoramaStories}
              />
              <HomeHighlights
                articleActivation={articleActivation}
                entries={entries}
                highlightIds={composition.highlightIds}
                observeRead={observeRead}
                othersById={composition.othersById}
              />
              <HomeCategorySections
                articleActivation={articleActivation}
                categoryLanes={composition.categoryLanes}
                entries={entries}
                observeRead={observeRead}
                othersById={composition.othersById}
              />
              <HomeRecent
                articleActivation={articleActivation}
                entries={entries}
                highlightIds={composition.highlightIds}
                latestScope={JSON.stringify([requestKey, activeSession?.latestRevision])}
                observeRead={observeRead}
                othersById={composition.othersById}
                recentIds={composition.latestIds}
              />
              <LoadMoreSentinel getEntries={getEntries} scrollRootRef={cardsRef} />
            </>
          )}
          {isZeroUnread && <HomeStates isZeroUnread />}
          {projection && (
            <HomeStates
              refreshError={Boolean(articleListError)}
              retryArticleList={retryArticleList}
            />
          )}
          {projection && isZeroUnread && loadMoreVisible && (
            <LoadMoreSentinel getEntries={getEntries} scrollRootRef={cardsRef} />
          )}
        </div>
      </AdaptiveScrollArea>
    </div>
  )
}

export default HomeEditorial

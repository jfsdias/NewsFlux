import { useStore } from "@nanostores/react"
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react"

import HomeCategorySections from "./HomeCategorySections"
import HomeEssentials from "./HomeEssentials"
import HomeHighlights from "./HomeHighlights"
import HomePanorama from "./HomePanorama"
import HomeRecent from "./HomeRecent"
import HomeRefresh from "./HomeRefresh"
import HomeStates from "./HomeStates"

import { getHomeRecentReadEntries, getStarredEntries } from "@/apis"
import ArticleEntry from "@/components/Article/ArticleEntry"
import AsideStories from "@/components/Article/AsideStories"
import LoadMoreSentinel from "@/components/Article/LoadMoreSentinel"
import SearchAndSortBar from "@/components/Article/SearchAndSortBar"
import MutedNotice from "@/components/Mutes/MutedNotice"
import SkippedNotice from "@/components/SkippedNotice"
import AdaptiveScrollArea from "@/components/ui/AdaptiveScrollArea"
import PullToRefresh from "@/components/ui/PullToRefresh"
import useArticleCardActivation from "@/hooks/useArticleCardActivation"
import useHomeEdition from "@/hooks/useHomeEdition"
import useHomeEssentialsModel from "@/hooks/useHomeEssentialsModel"
import useHomePanoramaStories from "@/hooks/useHomePanoramaStories"
import useHomeReaderProjectionPublisher from "@/hooks/useHomeReaderProjectionPublisher"
import useHomeResumeRefresh from "@/hooks/useHomeResumeRefresh"
import useHomeScrolled from "@/hooks/useHomeScrolled"
import useHomeStoriesPublisher from "@/hooks/useHomeStoriesPublisher"
import { polyglotState } from "@/hooks/useLanguage"
import useReadOnScroll from "@/hooks/useReadOnScroll"
import { usePagePlace } from "@/hooks/useTabPlace"
import {
  contentState,
  filteredEntriesState,
  notNewsProjectionState,
  standsOutState,
} from "@/store/contentState"
import {
  dataState,
  getDataSessionRevision,
  globallyHiddenFeedIdsState,
  unreadTotalState,
} from "@/store/dataState"
import { homeEssentialsEnabledState } from "@/store/homeEssentialsState"
import { homeIdentityState } from "@/store/homePageState"
import { muteClockState, muteScopeState, muteState } from "@/store/muteState"
import { asideItemsState, isAsideOpenState } from "@/store/notNewsState"
import { settingsState } from "@/store/settingsState"
import createArticleListRequestKey from "@/utils/article-list-request-key"
import prepareEntry from "@/utils/entry-presentation"
import { subscribeEntryStatusMutationEvents } from "@/utils/entry-status-mutation-events"
import {
  composeHomeSections,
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
import snapshotEssentials from "@/utils/home-essentials-snapshot"
import { getHomeIdentityKey } from "@/utils/home-page"
import {
  HOME_PERSONALIZATION_FRESHNESS_WINDOW,
  HOME_STARRED_PROFILE_LIMIT,
} from "@/utils/home-personalization-constants"
import {
  commitHomePersonalizationSnapshot,
  createHomePersonalizationGeneration,
  failHomePersonalizationProfile,
  invalidateHomePersonalizationGeneration,
  resolveHomePersonalizationProfile,
} from "@/utils/home-personalization-generation"
import { createHomePersonalizationProfile } from "@/utils/home-personalization-profile"
import { projectHomePersonalization } from "@/utils/home-personalization-projection"
import { partitionMutedEntries } from "@/utils/mutes"

import "./HomeEditorial.css"

// Without what is muted and what is not news, so neither becomes a highlight.
const getVisibleEntries = () => filteredEntriesState.get()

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
  refreshRef,
  retryArticleList,
  tabVisit,
}) => {
  const { articleListError, isArticleListReady, loadMoreVisible, total } = useStore(contentState, {
    keys: ["articleListError", "isArticleListReady", "loadMoreVisible", "total"],
  })
  const entries = useStore(filteredEntriesState)
  const { aside, hidden } = useStore(notNewsProjectionState)
  const asideItems = useStore(asideItemsState)
  const isAsideOpen = useStore(isAsideOpenState)
  const standsOut = useStore(standsOutState)
  const { polyglot } = useStore(polyglotState)
  const articleActivation = useArticleCardActivation(handleEntryClick)
  const { observeRead } = useReadOnScroll(cardsRef, entries)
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
  const { mayBeDue, refresh, restoreEdition, settle } = useHomeEdition({
    cardsRef,
    refreshArticleList,
  })
  useImperativeHandle(refreshRef, () => refresh, [refresh])

  useEffect(() => {
    let disposed = false
    // The edition the reader left for another tab: the same one, in the same order.
    const kept = generationRef.current ? null : tabVisit.get("home")
    if (kept) {
      generationRef.current = kept.generation
      generationIdRef.current = kept.generation.generationId
      committedProjectionRef.current = kept.projection
      restoreEdition(kept.session.builtAt)
      setSession({ ...kept.session, scrollRoot: cardsRef.current })
    }
    // The generation of the edition on the screen: a loaded list that makes no new one leaves it.
    let shownGeneration = kept?.generation ?? null
    // The last loaded list looked at, and whether another is on its way.
    let loadedRevision = kept ? contentState.get().articleListSnapshotRevision : null
    let isLoading = false
    // Entries read in the Essentials window, requested once per edition next to its list. Essentials
    // candidates only: Home renders as soon as the main list arrives and merges recent read entries
    // into Essentials if they settle afterwards.
    let recentRead = null
    const currentContext = (generation) => ({
      generationId: generation.generationId,
      requestKey: generation.requestKey,
      identityKey: generation.identityKey,
      sessionRevision: generation.sessionRevision,
    })
    const isCurrentGeneration = (generation) =>
      !disposed &&
      generationRef.current?.generationId === generation.generationId &&
      generation.requestKey === currentHomeSessionKey() &&
      generation.identityKey === getHomeIdentityKey(homeIdentityState.get()) &&
      generation.sessionRevision === getDataSessionRevision()

    const startGeneration = () => {
      const generation = createHomePersonalizationGeneration({
        generationId: ++generationIdRef.current,
        requestKey,
        identityKey: getHomeIdentityKey(homeIdentityState.get()),
        sessionRevision: getDataSessionRevision(),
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
    }

    // The read entries that came for a list so far: none while they are on their way, so Home never
    // waits for them.
    const recentReadFor = (snapshotRevision) => {
      if (recentRead?.snapshotRevision === snapshotRevision) {
        return recentRead.entries
      }
      const request = { snapshotRevision, entries: EMPTY_ENTRIES }
      recentRead = request
      // Essentials off: nothing ranks read entries, so nothing is requested.
      if (!homeEssentialsEnabledState.get()) {
        return request.entries
      }
      void getHomeRecentReadEntries()
        .then((response) =>
          Array.isArray(response?.entries)
            ? response.entries.map((entry) => prepareEntry(entry))
            : [],
        )
        .catch(() => [])
        .then((entries) => {
          if (disposed || recentRead !== request || entries.length === 0) {
            return null
          }
          request.entries = entries
          setSession((previous) => {
            if (
              previous?.requestKey !== requestKey ||
              previous.snapshotRevision !== request.snapshotRevision
            ) {
              return previous
            }
            return {
              ...previous,
              essentialsSnapshot: snapshotEssentials({
                entries: previous.essentialsSnapshot?.entries,
                now: previous.essentialsSnapshot?.now,
                readEntries: entries,
              }),
            }
          })
          return null
        })
      return request.entries
    }

    const commitEdition = ({ builtAt, snapshotRevision }) => {
      if (generationRef.current?.status !== "pending") {
        startGeneration()
      }
      const generation = generationRef.current
      // A profile that is late is the one of the edition before, not none.
      if (generation.profileStatus !== "ready" && shownGeneration?.profileStatus === "ready") {
        generationRef.current = {
          ...generation,
          profileStatus: "ready",
          profile: shownGeneration.profile,
        }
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

      generationRef.current = committed.generation
      shownGeneration = committed.generation
      committedProjectionRef.current = committed.projection
      setSession({
        builtAt,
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
        snapshotRevision,
        // Essentials ranks this snapshot until the next edition (no clock, no re-rank on scroll).
        essentialsSnapshot: snapshotEssentials({ readEntries: recentReadFor(snapshotRevision) }),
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
      const { articleListError, articleListSnapshotRevision, isArticleListReady } = content

      if (!isArticleListReady) {
        // Once per load: the list raises its revision a moment before it is ready.
        if (!isLoading) {
          isLoading = true
          if (!shownGeneration || mayBeDue()) {
            startGeneration()
            recentRead = null
            recentReadFor(articleListSnapshotRevision + 1)
          }
        }
        return
      }

      // Whether a list makes a new edition is decided once, when it is there: until then the reader
      // may go down the page, back to the top or into a story.
      if (isLoading || loadedRevision === null) {
        isLoading = false
        const hasLoaded =
          !articleListError &&
          articleListSnapshotRevision > 0 &&
          articleListSnapshotRevision !== loadedRevision
        const { builtAt, isNew } = settle({ hasLoaded, isFirst: !shownGeneration })
        // A list that failed was looked at too: Retry clears its error before it loads.
        loadedRevision = articleListSnapshotRevision
        if (isNew) {
          commitEdition({ builtAt, snapshotRevision: articleListSnapshotRevision })
          return
        }
        generationRef.current = shownGeneration ?? generationRef.current
      }
      setSession((previous) =>
        previous?.requestKey === requestKey
          ? appendHomeSessionEntries(previous, getVisibleEntries())
          : previous,
      )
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
  }, [cardsRef, entryListRef, mayBeDue, requestKey, restoreEdition, settle, tabVisit])

  useHomeResumeRefresh(refreshArticleList)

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
  // What is kept if the reader leaves for another tab, and the place put back on the return.
  useLayoutEffect(() => {
    if (activeSession) {
      tabVisit.set({
        home: {
          generation: generationRef.current,
          projection: committedProjectionRef.current,
          session: activeSession,
        },
      })
    }
  }, [activeSession, tabVisit])
  usePagePlace({ scrollerRef: cardsRef, ready: Boolean(activeSession), visit: tabVisit })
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
  // with every edition of Home, so each one loads again — and nothing starts before a list is loaded. Focus on one source, preferences and affinity never touch it.
  // `atTop` is the reader's position: no jumping while a new load runs.
  const panoramaSnapshotKey = activeSession
    ? `${requestKey}#${activeSession.snapshotRevision}`
    : null
  const liveEntryById = useMemo(
    () => new Map(entries.map((entry) => [String(entry.id), entry])),
    [entries],
  )
  // What Essentials shows, so no story appears twice; with Essentials off nothing is shown there.
  const shownPanoramaEntries = useMemo(
    () =>
      essentialsEnabled ? essentialItems.flatMap(({ entry, others }) => [entry, ...others]) : [],
    [essentialsEnabled, essentialItems],
  )
  const panoramaStories = useHomePanoramaStories({
    enabled: homePanorama === true && grouping === true,
    snapshotKey: panoramaSnapshotKey,
    atTop: !scrolled,
    liveEntryById,
    shownEntries: shownPanoramaEntries,
    excludedEntryIds,
    standsOut,
  })
  const gatheredIds = useMemo(
    () => new Set([...aside, ...hidden].map(({ entry }) => String(entry.id))),
    [aside, hidden],
  )
  const editionEntryIds = activeSession?.editionEntryIds
  const composition = useMemo(
    () =>
      projection
        ? composeHomeSections({
            projection,
            editionEntryIds,
            entries,
            groups,
            duplicateOption: removeDuplicates,
            essentialsIds,
            excludedEntryIds,
            panoramaStories: panoramaStories.map(({ id, entries: members }) => ({
              id,
              entryIds: members.map((member) => member.id),
            })),
            gatheredIds,
            standsOut,
          })
        : null,
    [
      projection,
      editionEntryIds,
      entries,
      groups,
      removeDuplicates,
      essentialsIds,
      excludedEntryIds,
      panoramaStories,
      gatheredIds,
      standsOut,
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
  useHomeStoriesPublisher({
    entries,
    essentialItems,
    isReady: Boolean(projection),
    standsOut,
    unread: unreadTotal,
  })
  // The band's representatives that are loaded entries go right after the Essentials in the
  // reader's order; entries that are not loaded are left out.
  const panoramaReaderIds = useMemo(
    () => panoramaStories.flatMap(({ id }) => (liveEntryById.has(String(id)) ? [id] : [])),
    [panoramaStories, liveEntryById],
  )
  // A story that left the screen (muted, or gone to the row at the end) is no next story; the open
  // row's stories come last.
  const isOnScreen = (id) => liveEntryById.has(String(id))
  const nextReaderProjection = composition
    ? {
        requestKey: createArticleListRequestKey({
          content: contentState.get(),
          settings: settingsState.get(),
          info: { from: "home", id: "" },
          sessionRevision: getDataSessionRevision(),
        }),
        sessionRevision,
        highlightIds: [
          ...essentialsIds,
          ...panoramaReaderIds,
          ...composition.highlightIds.filter((id) => isOnScreen(id)),
        ],
        recentIds: [
          ...composition.readerRecentIds.filter((id) => isOnScreen(id)),
          ...(isAsideOpen ? asideItems.map(({ entry }) => entry.id) : []),
        ],
      }
    : null
  useHomeReaderProjectionPublisher(nextReaderProjection, onReaderProjectionChange)
  const hasProjectedEntries = projection
    ? [...projection.highlightIds, ...projection.recentIds].some((id) => isOnScreen(id))
    : false
  // What is left may be in the row at the end, or hidden.
  const isZeroUnread = Boolean(
    activeSession && !hasProjectedEntries && (total === 0 || !loadMoreVisible),
  )
  // Still loading until the first session commits.
  const isInitialLoading = !activeSession && !(isArticleListReady && articleListError)
  const isInitialError = !activeSession && isArticleListReady && articleListError
  return (
    <div
      ref={rootRef}
      aria-busy={isInitialLoading}
      className={`home-editorial${scrolled ? " home-editorial-scrolled" : ""}`}
    >
      <SearchAndSortBar
        fullWidth
        homeMode
        homeRefresh={
          activeSession && <HomeRefresh builtAt={activeSession.builtAt} onRefresh={refresh} />
        }
      />
      <MutedNotice />
      <AdaptiveScrollArea
        ref={entryListRef}
        className="home-editorial-scroll"
        scrollableNodeProps={{ ref: cardsRef, tabIndex: -1 }}
        style={{ height: "100%" }}
      >
        <PullToRefresh enabled={Boolean(activeSession)} scrollRef={cardsRef} onRefresh={refresh} />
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
                latestScope={JSON.stringify([requestKey, activeSession?.snapshotRevision])}
                observeRead={observeRead}
                othersById={composition.othersById}
                recentIds={composition.latestIds}
              />
              <LoadMoreSentinel getEntries={getEntries} scrollRootRef={cardsRef} />
            </>
          )}
          {isZeroUnread && <HomeStates isZeroUnread />}
          {projection && (
            <HomeStates refreshError={Boolean(articleListError)} retryArticleList={refresh} />
          )}
          {projection && isZeroUnread && loadMoreVisible && (
            <LoadMoreSentinel getEntries={getEntries} scrollRootRef={cardsRef} />
          )}
          {projection && (
            <AsideStories
              key={requestKey}
              fold={null}
              isSelecting={false}
              renderEntry={(entry, props) => (
                <ArticleEntry {...props} articleActivation={articleActivation} entry={entry} />
              )}
            />
          )}
        </div>
      </AdaptiveScrollArea>
    </div>
  )
}

export default HomeEditorial

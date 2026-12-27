import { useStore } from "@nanostores/react"
import { useEffect, useMemo } from "react"

import HomeOtherSources from "./HomeOtherSources"

import { getProminenceWindow } from "@/apis/entries"
import ArticleCard from "@/components/Article/ArticleCard"
import ArticleEntry from "@/components/Article/ArticleEntry"
import EditorialListRow from "@/components/Article/EditorialListRow"
import { polyglotState } from "@/hooks/useLanguage"
import useProminence from "@/hooks/useProminence"
import { authState } from "@/store/authState"
import { contentState } from "@/store/contentState"
import { dataState } from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import { learnedState } from "@/store/notNewsLearningState"
import { ownerMarksState } from "@/store/ownerMarksState"
import { learnFromReadingState } from "@/store/readingSignalsState"
import { settingsState } from "@/store/settingsState"
import {
  resetStoryCandidateState,
  setStoryCandidateFailed,
  setStoryCandidatePending,
  setStoryCandidateReady,
  storyCandidateState,
} from "@/store/storyCandidateState"
import { projectRecentEntries } from "@/utils/home-editorial-projection"
import { getHomeIdentityKey } from "@/utils/home-page"
import createLatestSession from "@/utils/prominence/home-latest"
import { getStoryCandidates, storyCandidateRankingEndpoint } from "@/utils/story-candidate-api"
import startHomeStoryCandidateRuntime from "@/utils/story-candidate-runtime"
import {
  RankerScoreProvider,
  StoryRequestController,
  storyRows,
  useHomeStoryProjection,
} from "@/utils/story-identity"

const STORY_CANDIDATE_RANKING_ENABLED = storyCandidateRankingEndpoint() !== null

// With ranking on, Recent groups the ranker's same-story pairs (see ranker-score-provider.js) in
// the story worker. Any missing, busy or failed ranker answer gives no pairs: Recent stays as is.
const rankerStoryController = STORY_CANDIDATE_RANKING_ENABLED
  ? new StoryRequestController({
      isEnabled: () => true,
      scoreProvider: new RankerScoreProvider({ readCandidates: () => storyCandidateState.get() }),
    })
  : null

const getAuthenticatedStoryCandidates = (entries, options) =>
  getStoryCandidates(entries, { ...options, auth: authState.get() })

const HomeRecent = ({
  articleActivation,
  entries,
  highlightIds,
  latestScope,
  observeRead,
  othersById,
  recentIds,
}) => {
  const { polyglot } = useStore(polyglotState)
  const identity = useStore(homeIdentityState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const identityKey = getHomeIdentityKey(identity)
  const { articleListLayout, groupHomeStories, pageSize, similarityProfile } = useStore(
    settingsState,
    {
      keys: ["articleListLayout", "groupHomeStories", "pageSize", "similarityProfile"],
    },
  )
  const candidates = useStore(storyCandidateState, { keys: ["status", "requestKey"] })

  useEffect(() => {
    if (!STORY_CANDIDATE_RANKING_ENABLED) {
      return
    }
    // similarityProfile in the deps restarts the runtime (and resets the candidate state) when the
    // profile changes: the request key includes the profile, so candidates are re-ranked, not reused.
    const runtime = startHomeStoryCandidateRuntime({
      contentStore: contentState,
      identityKey,
      sessionRevision,
      pageSize,
      profile: similarityProfile ?? null,
      getCandidates: getAuthenticatedStoryCandidates,
      onPending: setStoryCandidatePending,
      onReady: setStoryCandidateReady,
      onFailed: setStoryCandidateFailed,
      onDispose: resetStoryCandidateState,
    })
    return () => runtime.dispose()
  }, [identityKey, sessionRevision, pageSize, similarityProfile])

  const recentEntries = useMemo(() => {
    const entryById = new Map(
      projectRecentEntries(entries, highlightIds).map((entry) => [entry.id, entry]),
    )
    return recentIds.map((id) => entryById.get(id)).filter(Boolean)
  }, [entries, highlightIds, recentIds])
  // "Group stories" off groups copies only, so the ranker groups nothing either.
  const rankerGrouping = rankerStoryController !== null && groupHomeStories !== false
  const storyItems = useHomeStoryProjection({
    recentEntries,
    sessionRevision,
    ...(rankerGrouping && {
      enabled: true,
      controller: rankerStoryController,
      scoreRevision: `${candidates.status}:${candidates.requestKey ?? ""}`,
    }),
  })
  const rows = useMemo(
    () =>
      storyItems
        ? storyRows(storyItems, othersById)
        : recentEntries.map((entry) => ({ entry, others: othersById?.get(entry.id) })),
    [storyItems, recentEntries, othersById],
  )

  const editorial = articleListLayout === "editorial"
  const scopeKey = JSON.stringify([latestScope, identityKey, sessionRevision])
  const { marks } = useStore(ownerMarksState)
  const learned = useStore(learnedState)
  const scores = useProminence(entries, {
    enabled: editorial,
    scopeKey,
    routeKind: "home",
    revision: sessionRevision,
    fetchWindow: getProminenceWindow,
    learning: learnFromReadingState.get(),
    consentStore: learnFromReadingState,
    learned,
    marks,
  })
  const assign = useMemo(
    () => (editorial && scopeKey ? createLatestSession() : null),
    [scopeKey, editorial],
  )
  const sizes = assign?.(rows, entries, scores)
  const renderEntry = (entry, props) => (
    <ArticleEntry
      {...props}
      articleActivation={articleActivation}
      entry={entry}
      observeRead={observeRead}
    />
  )

  if (rows.length === 0) {
    return null
  }

  return (
    <section
      aria-label={polyglot.t("home_page.section_recent")}
      className="home-article-section home-recent"
    >
      <div className="home-section-head">
        <h2 className="home-section-heading">{polyglot.t("home_page.section_recent")}</h2>
      </div>
      <ul className="home-compact-rows home-rows home-tiles">
        {rows.map(({ entry, others, story }) => (
          <li
            key={entry.id}
            className="home-row"
            data-story-id={story?.storyId}
            data-story-member-count={story?.memberCount}
          >
            {sizes?.get(entry.id)?.type ? (
              <EditorialListRow renderEntry={renderEntry} row={{ ...sizes.get(entry.id), entry }} />
            ) : (
              renderEntry(entry, { compactRow: true, layout: "column", presenter: ArticleCard })
            )}
            <HomeOtherSources
              articleActivation={articleActivation}
              entry={entry}
              others={others}
              polyglot={polyglot}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

export default HomeRecent

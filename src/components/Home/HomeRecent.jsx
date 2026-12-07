import { useStore } from "@nanostores/react"
import { useEffect, useMemo } from "react"

import HomeOtherSources from "./HomeOtherSources"

import ArticleCard from "@/components/Article/ArticleCard"
import ArticleEntry from "@/components/Article/ArticleEntry"
import { polyglotState } from "@/hooks/useLanguage"
import { authState } from "@/store/authState"
import { contentState } from "@/store/contentState"
import { dataState } from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import {
  resetStoryCandidateState,
  setStoryCandidateFailed,
  setStoryCandidatePending,
  setStoryCandidateReady,
} from "@/store/storyCandidateState"
import { projectRecentEntries } from "@/utils/home-editorial-projection"
import { getHomeIdentityKey } from "@/utils/home-page"
import { getStoryCandidates, storyCandidateRankingEndpoint } from "@/utils/story-candidate-api"
import startHomeStoryCandidateRuntime from "@/utils/story-candidate-runtime"
import { useHomeStoryProjection } from "@/utils/story-identity"

const STORY_CANDIDATE_RANKING_ENABLED = storyCandidateRankingEndpoint() !== null

const getAuthenticatedStoryCandidates = (entries, options) =>
  getStoryCandidates(entries, { ...options, auth: authState.get() })

const HomeRecent = ({
  articleActivation,
  entries,
  highlightIds,
  observeRead,
  othersById,
  recentIds,
}) => {
  const { polyglot } = useStore(polyglotState)
  const identity = useStore(homeIdentityState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const identityKey = getHomeIdentityKey(identity)

  useEffect(() => {
    if (!STORY_CANDIDATE_RANKING_ENABLED) {
      return
    }
    const runtime = startHomeStoryCandidateRuntime({
      contentStore: contentState,
      identityKey,
      sessionRevision,
      getCandidates: getAuthenticatedStoryCandidates,
      onPending: setStoryCandidatePending,
      onReady: setStoryCandidateReady,
      onFailed: setStoryCandidateFailed,
      onDispose: resetStoryCandidateState,
    })
    return () => runtime.dispose()
  }, [identityKey, sessionRevision])

  const recentEntries = useMemo(() => {
    const entryById = new Map(
      projectRecentEntries(entries, highlightIds).map((entry) => [entry.id, entry]),
    )
    return recentIds.map((id) => entryById.get(id)).filter(Boolean)
  }, [entries, highlightIds, recentIds])
  const storyItems = useHomeStoryProjection({ recentEntries, sessionRevision })
  const effectiveEntries = storyItems
    ? storyItems.map((item) =>
        item.type === "story"
          ? {
              ...item.representative,
              _storyData: item.data,
              _storyAlternatives: item.alternatives,
            }
          : item.data,
      )
    : recentEntries

  if (effectiveEntries.length === 0) {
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
        {effectiveEntries.map((entry) => (
          <li
            key={entry.id}
            className="home-row"
            data-story-id={entry._storyData?.storyId}
            data-story-member-count={entry._storyData?.memberCount}
          >
            <ArticleEntry
              compactRow
              articleActivation={articleActivation}
              entry={entry}
              layout="column"
              observeRead={observeRead}
              presenter={ArticleCard}
            />
            <HomeOtherSources
              articleActivation={articleActivation}
              others={othersById?.get(entry.id)}
              polyglot={polyglot}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

export default HomeRecent

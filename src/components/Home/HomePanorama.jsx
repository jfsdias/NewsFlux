import { useCallback, useId, useMemo } from "react"

import HomeCoverage from "./HomeCoverage"
import SourceChip from "./HomeSourceChip"

import useSourceNames from "@/hooks/useHomeSourceNames"
import useOpenUnloaded from "@/hooks/useOpenUnloaded"
import { getEditorialTitle } from "@/utils/home-editorial-intelligence"
import { PANORAMA_SCOPES } from "@/utils/panorama-scopes"

import "./HomePanorama.css"

/**
 * One panorama story: the representative's full headline (never ellipsized or clamped, 44 px
 * target) and its coverage — the source chip, "N sources · M articles" and the disclosure with every
 * article of the story and "Show separately". An article that is not loaded has no text: on tap it
 * is fetched whole (`getEntry` + `prepareEntry`) and then opened the normal way; while waiting a
 * second tap does nothing, and if the fetch fails the reader route shows its own error state.
 */
const PanoramaItem = ({ activation, others, polyglot, resolveSource, story }) => {
  const representative = story.entries[0]
  const { feed, name } = resolveSource(representative)
  // Every article of the story, plus the copies composition hid under the story: nothing becomes
  // unreachable. The representative comes first, then the rest.
  const articles = useMemo(() => {
    const seen = new Set()
    const list = []
    for (const member of [...story.entries, ...(others ?? [])]) {
      const id = String(member?.id)
      if (member != null && !seen.has(id)) {
        seen.add(id)
        list.push(member)
      }
    }
    return list
  }, [story.entries, others])
  const rest = articles.slice(1)
  const title = getEditorialTitle(representative, polyglot.t("article_card.untitled_article"))
  return (
    <li
      className={`home-essentials-item home-panorama-item ${
        representative.status === "read" ? "read" : "unread"
      }`}
    >
      <div className="home-essentials-body">
        <a
          {...activation.getPrimaryLinkProps(representative)}
          className="home-essentials-title"
          data-tab-anchor={String(representative.id)}
        >
          {title}
        </a>
        {rest.length > 0 ? (
          <HomeCoverage
            articleActivation={activation}
            entry={representative}
            others={rest}
            polyglot={polyglot}
            reason={story.reason}
            variant="essentials"
          />
        ) : (
          <span className="home-essentials-sources home-essentials-sources-static">
            <SourceChip feed={feed} name={name} />
          </span>
        )}
      </div>
    </li>
  )
}

/** The lists of the band: one per scope that has stories, or a single one when none has a scope. */
const listsOf = (stories) => {
  const scoped = PANORAMA_SCOPES.map((scope) => ({
    scope,
    stories: stories.filter((story) => story.scope === scope),
  })).filter((list) => list.stories.length > 0)
  return scoped.length > 0 ? scoped : [{ scope: null, stories }]
}

/**
 * The Panorama band (NF-0906), right after Essentials: up to five stories that three or more outlets
 * published in the last 24 hours, most outlets first — or, when the reader marked folders in
 * Settings, up to three per group: Local, National and World, each under its own heading. The band
 * is a section of its own; with no story nothing is rendered — no heading, no placeholder. The list
 * reuses the Essentials look and columns (including the open Duo's two columns over the crease),
 * without the number column.
 */
const HomePanorama = ({ articleActivation, liveEntryById, othersById, polyglot, stories }) => {
  const headingId = useId()
  const resolveSource = useSourceNames()
  const isEntryLoaded = useCallback(
    (member) => Boolean(liveEntryById?.has(String(member.id))),
    [liveEntryById],
  )
  const panoramaActivation = useOpenUnloaded({ articleActivation, isLoaded: isEntryLoaded })

  if (!stories || stories.length === 0) {
    return null
  }

  return (
    <section aria-labelledby={headingId} className="home-essentials home-panorama">
      <div className="home-section-head">
        <div>
          <h2 className="home-section-heading" id={headingId}>
            {polyglot.t("home_page.panorama_heading")}
          </h2>
          <span className="home-section-sub">{polyglot.t("home_page.panorama_sub")}</span>
        </div>
      </div>
      {listsOf(stories).map((list) => (
        <div key={list.scope ?? "all"} className="home-panorama-group">
          {list.scope && (
            <h3 className="home-panorama-scope" id={`${headingId}-${list.scope}`}>
              {polyglot.t(`home_page.panorama_scope_${list.scope}`)}
            </h3>
          )}
          <div className="home-essentials-card home-panorama-card">
            <ol
              aria-labelledby={list.scope ? `${headingId}-${list.scope}` : headingId}
              className="home-essentials-list home-panorama-list"
            >
              {list.stories.map((story) => (
                <PanoramaItem
                  key={String(story.id)}
                  activation={panoramaActivation}
                  others={othersById?.get(story.id) ?? othersById?.get(String(story.id)) ?? []}
                  polyglot={polyglot}
                  resolveSource={resolveSource}
                  story={story}
                />
              ))}
            </ol>
          </div>
        </div>
      ))}
    </section>
  )
}

export default HomePanorama

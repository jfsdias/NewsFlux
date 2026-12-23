import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useId, useMemo, useRef } from "react"
import { useLocation, useNavigate } from "react-router"

import HomeCoverage from "./HomeCoverage"
import SourceChip from "./HomeSourceChip"

import { getEntry } from "@/apis"
import useSourceNames from "@/hooks/useHomeSourceNames"
import { getDataSessionRevision } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import prepareEntry from "@/utils/entry-presentation"
import { getEditorialTitle } from "@/utils/home-editorial-intelligence"
import { PANORAMA_SCOPES } from "@/utils/panorama-scopes"
import { buildEntryDetailPath, extractBasePath, getSafeExternalUrl } from "@/utils/url"

import "./HomePanorama.css"

const isModifiedActivation = (event) =>
  event.altKey || event.ctrlKey || event.metaKey || event.shiftKey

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
        <a {...activation.getPrimaryLinkProps(representative)} className="home-essentials-title">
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
  const { openSourceOnCardClick } = useStore(settingsState, { keys: ["openSourceOnCardClick"] })
  const location = useLocation()
  const navigate = useNavigate()
  // The base path of the router, not an href: navigate() adds the basename itself, as
  // handleEntryClick does.
  const basePath = extractBasePath(location.pathname)
  // While an unloaded article is being fetched, a second tap does nothing.
  const pendingIdRef = useRef(null)
  const mountedRef = useRef(true)
  const pathRef = useRef(location.pathname)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  useEffect(() => {
    pathRef.current = location.pathname
  }, [location.pathname])

  const openUnloaded = useCallback(
    async (member) => {
      if (pendingIdRef.current !== null) {
        return
      }
      pendingIdRef.current = String(member.id)
      // The tap's context: the article opens only if the reader is still exactly there when the
      // fetch answers.
      const tappedPath = location.pathname
      const tappedRevision = getDataSessionRevision()
      const stillWhereTapped = () =>
        mountedRef.current &&
        pathRef.current === tappedPath &&
        getDataSessionRevision() === tappedRevision
      try {
        const prepared = prepareEntry(await getEntry(member.id))
        if (stillWhereTapped()) {
          articleActivation.openInReactFlux(prepared)
        }
      } catch {
        if (stillWhereTapped()) {
          // The article's own address in the app: the reader shows its own error state there.
          navigate(buildEntryDetailPath(basePath, member.id))
        }
      } finally {
        pendingIdRef.current = null
      }
    },
    [articleActivation, basePath, location.pathname, navigate],
  )

  // The same activation as every other card, except that a tap on an article that is not loaded
  // fetches it first. Modified clicks and "open source on tap" keep their normal behaviour.
  const panoramaActivation = useMemo(
    () => ({
      ...articleActivation,
      getPrimaryLinkProps: (member) => {
        const props = articleActivation.getPrimaryLinkProps(member)
        if (liveEntryById?.has(String(member.id))) {
          return props
        }
        const opensSource = openSourceOnCardClick && getSafeExternalUrl(member.url) !== null
        return {
          ...props,
          onClick: (event) => {
            if (event.defaultPrevented) {
              return
            }
            if (!opensSource && !isModifiedActivation(event)) {
              event.preventDefault()
              void openUnloaded(member)
              return
            }
            props.onClick(event)
          },
        }
      },
    }),
    [articleActivation, liveEntryById, openSourceOnCardClick, openUnloaded],
  )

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

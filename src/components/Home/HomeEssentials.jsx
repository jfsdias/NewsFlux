import { IconDown, IconInfoCircle, IconUp } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useId, useMemo, useRef, useState } from "react"

import EssentialsBriefing from "./EssentialsBriefing"
import HomeIntelligence from "./HomeIntelligence"
import HomeSheet from "./HomeSheet"
import HomeSourceRecommendations from "./HomeSourceRecommendations"
import { HomeToolsSheet, HomeToolsTrigger } from "./HomeTools"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import useHomeLearnedAffinity from "@/hooks/useHomeLearnedAffinity"
import { catalogFeedsByIdState } from "@/store/dataState"
import { homeEssentialsEnabledState, setHomeEssentialsEnabled } from "@/store/homeEssentialsState"
import { settingsState } from "@/store/settingsState"
import {
  getEditorialTitle,
  groupHomeStories,
  projectFocus,
  selectBriefing,
} from "@/utils/home-editorial-intelligence"
import {
  buildEssentialItems,
  countEssentialSources,
  readAtFirstSight,
  rememberFirstSeenStatus,
} from "@/utils/home-essentials"
import { getSourceDisplayName } from "@/utils/source-identity"
import buildSourceReview from "@/utils/source-review"

import "./HomeEssentials.css"

const LIMIT = 250
const sourceId = (entry) => entry.feed_id ?? entry.feed?.id
const INFO_KEYS = [1, 2, 3, 4, 5, 6].map((number) => `home_page.essentials_info_${number}`)

const useSourceNames = () => {
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  return (entry) => {
    const id = sourceId(entry)
    const catalogFeed = catalogFeedsById.get(String(id))
    const entryFeed =
      id != null && entry.feed?.id != null && String(entry.feed.id) === String(id)
        ? entry.feed
        : null
    const feed = catalogFeed ?? entryFeed ?? {}
    const name = getSourceDisplayName(catalogFeed ?? {}) || getSourceDisplayName(entryFeed ?? {})
    return { feed, name: name || String(id ?? "") }
  }
}

const SourceChip = ({ feed, name }) => (
  <span className="home-essentials-chip">
    <FeedSourceMark className="home-essentials-chip-mark" feed={feed} size={16} />
    <span className="home-essentials-chip-name">{name}</span>
  </span>
)

const EssentialItem = ({ articleActivation, item, polyglot, resolveSource, title }) => {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const { feed, name } = resolveSource(item.entry)
  const count = item.others.length
  return (
    <li className={`home-essentials-item ${item.entry.status === "read" ? "read" : "unread"}`}>
      <span aria-hidden="true" className="home-essentials-number">
        {item.number}
      </span>
      <div className="home-essentials-body">
        <a {...articleActivation.getPrimaryLinkProps(item.entry)} className="home-essentials-title">
          {title}
        </a>
        {count > 0 ? (
          <button
            aria-controls={listId}
            aria-expanded={open}
            className="home-essentials-sources"
            type="button"
            aria-label={polyglot.t("home_page.essentials_other_sources_label", {
              smart_count: count,
              source: name,
            })}
            onClick={() => setOpen((value) => !value)}
          >
            <SourceChip feed={feed} name={name} />
            <span className="home-essentials-plus">
              {polyglot.t("home_page.essentials_other_sources", { smart_count: count })}
              {open ? <IconUp aria-hidden="true" /> : <IconDown aria-hidden="true" />}
            </span>
          </button>
        ) : (
          <span className="home-essentials-sources home-essentials-sources-static">
            <SourceChip feed={feed} name={name} />
          </span>
        )}
        {count > 0 && open && (
          <div id={listId}>
            <p className="home-essentials-grouped">
              {polyglot.t(
                item.reason === "duplicate"
                  ? "home_page.essentials_grouped_duplicate"
                  : "home_page.essentials_grouped_headline",
              )}
            </p>
            <ul className="home-essentials-others">
              {item.others.map((other) => {
                const otherSource = resolveSource(other)
                return (
                  <li key={other.id}>
                    <a {...articleActivation.getPrimaryLinkProps(other)}>
                      <SourceChip feed={otherSource.feed} name={otherSource.name} />
                      <span className="home-essentials-other-title">
                        {getEditorialTitle(other, polyglot.t("article_card.untitled_article"))}
                      </span>
                    </a>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </li>
  )
}

const useEssentialsModel = ({ enabled, entries, profile, toolsOpen }) => {
  const [feedId, setFeedId] = useState("")
  const [categoryId, setCategoryId] = useState("")
  const [now, setNow] = useState(() => Date.now())
  const [preferences, setPreferences] = useState({ sources: {}, categories: {} })
  const [previousPreferences, setPreviousPreferences] = useState(null)
  const { groupHomeStories: grouping, removeDuplicates } = useStore(settingsState, {
    keys: ["groupHomeStories", "removeDuplicates"],
  })
  const learnedAffinity = useHomeLearnedAffinity(enabled)
  useEffect(() => {
    if (!enabled) {
      return
    }
    // The relative-time clock only matters while the tab is visible: pause it when hidden and
    // catch up as soon as the tab returns.
    let timer = null
    const stop = () => {
      globalThis.clearInterval(timer)
      timer = null
    }
    const start = () => {
      if (timer === null) {
        timer = globalThis.setInterval(() => setNow(Date.now()), 60_000)
      }
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stop()
      } else {
        setNow(Date.now())
        start()
      }
    }
    if (document.visibilityState !== "hidden") {
      start()
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      stop()
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [enabled])
  const loaded = useMemo(() => entries.slice(0, LIMIT), [entries])
  // Rank by the status each entry had when it first loaded, so reading one does not reorder the list.
  const [firstSeenStatus, setFirstSeenStatus] = useState(() =>
    rememberFirstSeenStatus(new Map(), loaded),
  )
  const nextFirstSeenStatus = rememberFirstSeenStatus(firstSeenStatus, loaded)
  if (nextFirstSeenStatus !== firstSeenStatus) {
    setFirstSeenStatus(nextFirstSeenStatus)
  }
  const readEntryIds = useMemo(() => readAtFirstSight(firstSeenStatus), [firstSeenStatus])
  const sources = useMemo(() => {
    const found = new Map()
    for (const entry of loaded) {
      const id = sourceId(entry)
      if (id != null && !found.has(String(id))) {
        found.set(String(id), entry.feed?.title || String(id))
      }
    }
    return [...found]
  }, [loaded])
  const categories = useMemo(() => {
    const found = new Map()
    for (const entry of loaded) {
      const category = entry.feed?.category
      if (category?.id != null && !found.has(String(category.id))) {
        found.set(String(category.id), category.title || String(category.id))
      }
    }
    return [...found]
  }, [loaded])
  const activeFeedId = sources.some(([id]) => id === feedId) ? feedId : ""
  const activeCategoryId = categories.some(([id]) => id === categoryId) ? categoryId : ""
  const focused = useMemo(() => projectFocus(loaded, activeFeedId), [loaded, activeFeedId])
  // Performance (PR #332): the briefing and story groups are only computed while they are shown.
  const groups = useMemo(
    () =>
      grouping && (enabled || toolsOpen)
        ? groupHomeStories(loaded, { duplicateOption: removeDuplicates })
        : [],
    [grouping, enabled, toolsOpen, loaded, removeDuplicates],
  )
  const briefing = useMemo(
    () =>
      selectBriefing(enabled, focused, {
        preferences: preferences.sources,
        categoryPreferences: preferences.categories,
        now,
        groups,
        profile,
        learnedAffinity,
        readEntryIds,
      }),
    [enabled, focused, preferences, now, groups, profile, learnedAffinity, readEntryIds],
  )
  const items = useMemo(() => buildEssentialItems(briefing.entries, groups), [briefing, groups])
  const sourceReview = useMemo(
    () => (enabled && toolsOpen ? buildSourceReview(loaded, grouping ? groups : null) : []),
    [enabled, toolsOpen, loaded, grouping, groups],
  )
  const updatePreferences = (next) => {
    setPreviousPreferences(preferences)
    setPreferences(next)
  }
  const controls = {
    activeCategoryId,
    activeFeedId,
    canUndo: previousPreferences !== null,
    preferences,
    reset: () => updatePreferences({ sources: {}, categories: {} }),
    setCategoryId,
    setFeedId,
    undo: () => {
      setPreferences(previousPreferences)
      setPreviousPreferences(null)
    },
    updatePreferences,
  }
  const refreshNow = () => setNow(Date.now())
  return { categories, controls, items, now, refreshNow, sourceReview, sources }
}

// Every Essential is visible at every width: five short headlines fit a closed phone, and hiding
// two behind "+2 more" cost a tap for no space gained.
const EssentialsList = ({ articleActivation, items, polyglot }) => {
  const resolveSource = useSourceNames()
  return (
    <div className="home-essentials-card">
      <ol aria-label={polyglot.t("home_page.essentials")} className="home-essentials-list">
        {items.map((item) => (
          <EssentialItem
            key={item.entry.id}
            articleActivation={articleActivation}
            item={item}
            polyglot={polyglot}
            resolveSource={resolveSource}
            title={getEditorialTitle(item.entry, polyglot.t("article_card.untitled_article"))}
          />
        ))}
      </ol>
    </div>
  )
}

const HomeEssentials = ({ articleActivation, entries, personalizationNote, polyglot, profile }) => {
  const enabled = useStore(homeEssentialsEnabledState)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [articlesOpen, setArticlesOpen] = useState(false)
  const [restoreArticlesFocus, setRestoreArticlesFocus] = useState(true)
  const articlesTriggerRef = useRef(null)
  const { categories, controls, items, refreshNow, sourceReview, sources } = useEssentialsModel({
    enabled,
    entries,
    profile,
    toolsOpen,
  })
  const resolveSource = useSourceNames()
  const headingId = useId()
  const trigger = (
    <HomeToolsTrigger open={toolsOpen} polyglot={polyglot} onToggle={() => setToolsOpen(true)} />
  )
  const sheets = (
    <>
      <HomeToolsSheet open={toolsOpen} polyglot={polyglot} onClose={() => setToolsOpen(false)}>
        <HomeIntelligence
          categories={categories}
          controls={controls}
          enabled={enabled}
          personalizationNote={personalizationNote}
          polyglot={polyglot}
          sourceReview={sourceReview}
          sources={sources}
          onToggleEnabled={(next) => {
            refreshNow()
            setHomeEssentialsEnabled(next)
          }}
        />
        <HomeSourceRecommendations entries={entries} polyglot={polyglot} />
      </HomeToolsSheet>
      <HomeSheet
        restoreFocus={restoreArticlesFocus}
        returnFocusRef={articlesTriggerRef}
        title={polyglot.t("home_page.essentials_loaded_title")}
        visible={articlesOpen}
        afterClose={() => {
          if (!restoreArticlesFocus) {
            document.querySelector(".article-content")?.focus({ preventScroll: true })
          }
        }}
        onClose={() => setArticlesOpen(false)}
      >
        <p>{polyglot.t("home_page.essentials_loaded_explanation")}</p>
        {articlesOpen &&
          (entries.length === 0 ? (
            <p role="status">{polyglot.t("home_page.essentials_loaded_empty")}</p>
          ) : (
            <ul className="home-essentials-loaded-list">
              {entries.map((entry, index) => {
                const { name } = resolveSource(entry)
                const linkProps = articleActivation.getPrimaryLinkProps(entry)
                return (
                  <li key={`${entry.id}-${index}`}>
                    <a
                      {...linkProps}
                      onClick={(event) => {
                        const wasPrevented = event.defaultPrevented
                        linkProps.onClick(event)
                        if (!wasPrevented && event.defaultPrevented) {
                          setRestoreArticlesFocus(false)
                          setArticlesOpen(false)
                        }
                      }}
                    >
                      <span>
                        {getEditorialTitle(entry, polyglot.t("article_card.untitled_article"))}
                      </span>
                      <span className="home-essentials-loaded-source">{name}</span>
                    </a>
                  </li>
                )
              })}
            </ul>
          ))}
      </HomeSheet>
      <HomeSheet
        title={polyglot.t("home_page.essentials_info_title")}
        visible={infoOpen}
        onClose={() => setInfoOpen(false)}
      >
        <ul className="home-essentials-info">
          {INFO_KEYS.map((key) => (
            <li key={key}>{polyglot.t(key)}</li>
          ))}
        </ul>
      </HomeSheet>
    </>
  )

  // The sheets live outside the on/off branches so switching Essentials off keeps the sheet open.
  if (!enabled) {
    return (
      <>
        <div className="home-essentials-off">
          <span>{polyglot.t("home_page.essentials_hidden")}</span>
          <button
            type="button"
            onClick={() => {
              refreshNow()
              setHomeEssentialsEnabled(true)
            }}
          >
            {polyglot.t("home_page.essentials_show")}
          </button>
          {trigger}
        </div>
        {sheets}
      </>
    )
  }

  const sourceCount = countEssentialSources(items)
  return (
    <>
      <section aria-labelledby={headingId} className="home-essentials">
        <div className="home-section-head">
          <div>
            <h2 className="home-section-heading" id={headingId}>
              {polyglot.t("home_page.essentials")}
            </h2>
            {items.length > 0 && (
              <span className="home-section-sub">
                {polyglot.t("home_page.essentials_summary", {
                  sources: polyglot.t("home_page.essentials_sources", { smart_count: sourceCount }),
                  stories: polyglot.t("home_page.essentials_stories", {
                    smart_count: items.length,
                  }),
                })}
              </span>
            )}
          </div>
          <div className="home-section-actions">
            <button
              aria-haspopup="dialog"
              aria-label={polyglot.t("home_page.essentials_info_label")}
              className="home-icon-button"
              type="button"
              onClick={() => setInfoOpen(true)}
            >
              <IconInfoCircle aria-hidden="true" />
            </button>
            {trigger}
          </div>
        </div>
        {items.length === 0 ? (
          <p className="home-essentials-empty" role="status">
            {polyglot.t("home_page.essentials_empty")}
          </p>
        ) : (
          <>
            <EssentialsList
              articleActivation={articleActivation}
              items={items}
              polyglot={polyglot}
            />
            {/* Optional and on tap only; absent while AI is off. */}
            <EssentialsBriefing
              articleActivation={articleActivation}
              items={items}
              polyglot={polyglot}
            />
          </>
        )}
        <button
          ref={articlesTriggerRef}
          aria-haspopup="dialog"
          className="home-essentials-expand"
          type="button"
          onClick={() => {
            refreshNow()
            setRestoreArticlesFocus(true)
            setArticlesOpen(true)
          }}
        >
          {polyglot.t("home_page.essentials_loaded_button")}
        </button>
      </section>
      {sheets}
    </>
  )
}

export default HomeEssentials

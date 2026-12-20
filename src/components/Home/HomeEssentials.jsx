import { IconDown, IconInfoCircle, IconUp } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useId, useMemo, useRef, useState } from "react"

import EssentialsBriefing from "./EssentialsBriefing"
import HomeBriefingSheet from "./HomeBriefingSheet"
import HomeIntelligence from "./HomeIntelligence"
import HomeSheet from "./HomeSheet"
import SourceChip from "./HomeSourceChip"
import HomeSourceRecommendations from "./HomeSourceRecommendations"
import { HomeToolsSheet, HomeToolsTrigger } from "./HomeTools"

import useSourceNames from "@/hooks/useHomeSourceNames"
import { homeEssentialsEnabledState, setHomeEssentialsEnabled } from "@/store/homeEssentialsState"
import { buildHomeBriefingView, indexEntriesById } from "@/utils/home-briefing-view"
import { getEditorialTitle } from "@/utils/home-editorial-intelligence"
import { countEssentialSources } from "@/utils/home-essentials"
import buildSourceReview from "@/utils/source-review"

import "./HomeEssentials.css"

const INFO_KEYS = [1, 2, 3, 4, 5, 6].map((number) => `home_page.essentials_info_${number}`)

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
        {item.balanceReason && (
          <details className="home-balance-reason">
            <summary>{polyglot.t("home_page.balance_why")}</summary>
            <p>{polyglot.t(`home_page.${item.balanceReason}`)}</p>
          </details>
        )}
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

// `model` comes from useHomeEssentialsModel in HomeEditorial, which also keeps Essentials'
// stories out of the sections below.
const HomeEssentials = ({ articleActivation, entries, model, personalizationNote, polyglot }) => {
  const enabled = useStore(homeEssentialsEnabledState)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [articlesOpen, setArticlesOpen] = useState(false)
  const [briefingOpen, setBriefingOpen] = useState(false)
  const [restoreArticlesFocus, setRestoreArticlesFocus] = useState(true)
  const articlesTriggerRef = useRef(null)
  const briefingTriggerRef = useRef(null)
  const { categories, controls, grouping, groups, items, loaded, now, sources } = model
  // Performance (PR #332): the source review is only computed while Home tools are open.
  const sourceReview = useMemo(
    () => (enabled && toolsOpen ? buildSourceReview(loaded, grouping ? groups : null) : []),
    [enabled, toolsOpen, loaded, grouping, groups],
  )
  const resolveSource = useSourceNames()
  // The read-only "View briefing" sheet projects the very same items, frozen to the snapshot's
  // `now`: no model request, no write, and stable until the Home snapshot refreshes.
  const briefing = useMemo(
    () =>
      buildHomeBriefingView(items, {
        now,
        resolveSourceName: (entry) => resolveSource(entry).name,
      }),
    [items, now, resolveSource],
  )
  const briefingEntriesById = useMemo(() => indexEntriesById(items), [items])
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
          onToggleEnabled={(next) => setHomeEssentialsEnabled(next)}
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
      <HomeBriefingSheet
        articleActivation={articleActivation}
        briefing={briefing}
        entriesById={briefingEntriesById}
        open={briefingOpen}
        polyglot={polyglot}
        returnFocusRef={briefingTriggerRef}
        onClose={() => setBriefingOpen(false)}
      />
    </>
  )

  // The sheets live outside the on/off branches so switching Essentials off keeps the sheet open.
  if (!enabled) {
    return (
      <>
        <div className="home-essentials-off">
          <span>{polyglot.t("home_page.essentials_hidden")}</span>
          <button type="button" onClick={() => setHomeEssentialsEnabled(true)}>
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
            {items.length > 0 && (
              <button
                ref={briefingTriggerRef}
                aria-haspopup="dialog"
                className="home-briefing-trigger"
                type="button"
                onClick={() => setBriefingOpen(true)}
              >
                {polyglot.t("home_page.essentials_view_briefing")}
              </button>
            )}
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

import { IconInfoCircle, IconSound } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useId, useMemo, useRef, useState } from "react"

import EssentialsBriefing from "./EssentialsBriefing"
import HomeBriefingSheet from "./HomeBriefingSheet"
import HomeCoverage from "./HomeCoverage"
import HomeIntelligence from "./HomeIntelligence"
import HomeSheet from "./HomeSheet"
import SourceChip from "./HomeSourceChip"
import HomeSourceRecommendations from "./HomeSourceRecommendations"
import { HomeToolsSheet, HomeToolsTrigger } from "./HomeTools"

import ResponsiveCover from "@/components/Article/ResponsiveCover"
import useEntryCover from "@/hooks/useEntryCover"
import useSourceNames from "@/hooks/useHomeSourceNames"
import listenToEssentials from "@/platform/listen"
import { isNative } from "@/platform/runtime"
import { homeEssentialsEnabledState, setHomeEssentialsEnabled } from "@/store/homeEssentialsState"
import {
  getPhotoSize,
  isUnfitLargePhoto,
  PHOTO_SIZES,
  withLargePhotosOnly,
} from "@/utils/editorial-layout"
import { buildHomeBriefingView, indexEntriesById } from "@/utils/home-briefing-view"
import { getEditorialTitle } from "@/utils/home-editorial-intelligence"
import { countEssentialSources } from "@/utils/home-essentials"
import { getLoadedFileWidth } from "@/utils/images"
import EMPTY_PICTURE_SRC from "@/utils/responsive-cover-placeholder"
import buildSourceReview from "@/utils/source-review"

import "./HomeEssentials.css"

const INFO_KEYS = [1, 2, 3, 4, 5, 6].map((number) => `home_page.essentials_info_${number}`)
// Same crop range as ArticleGridCard: extreme ratios stay letterboxed instead of cropped.
const MIN_LEAD_CROP_RATIO = 2 / 3
const MAX_LEAD_CROP_RATIO = 3

const getAspectRatio = (width, height) => {
  const numericWidth = Number(width)
  const numericHeight = Number(height)
  if (
    !Number.isFinite(numericWidth) ||
    numericWidth <= 0 ||
    !Number.isFinite(numericHeight) ||
    numericHeight <= 0
  ) {
    return null
  }
  return numericWidth / numericHeight
}

const shouldCropLead = (aspectRatio) =>
  aspectRatio !== null && aspectRatio >= MIN_LEAD_CROP_RATIO && aspectRatio <= MAX_LEAD_CROP_RATIO

const EssentialMeta = ({ articleActivation, item, polyglot, resolveSource }) => {
  const { feed, name } = resolveSource(item.entry)
  const count = item.others.length
  return (
    <>
      {item.balanceReason && (
        <details className="home-balance-reason">
          <summary>{polyglot.t("home_page.balance_why")}</summary>
          <p>{polyglot.t(`home_page.${item.balanceReason}`)}</p>
        </details>
      )}
      {count > 0 ? (
        <HomeCoverage
          articleActivation={articleActivation}
          entry={item.entry}
          others={item.others}
          polyglot={polyglot}
          reason={item.reason}
          variant="essentials"
        />
      ) : (
        <span className="home-essentials-sources home-essentials-sources-static">
          <SourceChip feed={feed} name={name} />
        </span>
      )}
    </>
  )
}

const EssentialItem = ({ articleActivation, item, polyglot, resolveSource, title }) => (
  <li className={`home-essentials-item ${item.entry.status === "read" ? "read" : "unread"}`}>
    <span aria-hidden="true" className="home-essentials-number">
      {item.number}
    </span>
    <div className="home-essentials-body">
      <a {...articleActivation.getPrimaryLinkProps(item.entry)} className="home-essentials-title">
        {title}
      </a>
      <EssentialMeta
        articleActivation={articleActivation}
        item={item}
        polyglot={polyglot}
        resolveSource={resolveSource}
      />
    </div>
  </li>
)

// Essential #1 is a magazine lead only while a large photo of its entry loads; once each has failed,
// or turned out small or a strip, it is the compact row, with no empty frame.
const EssentialLeadItem = ({ articleActivation, item, polyglot, resolveSource, title }) => {
  const { cover, onError, onLoad } = useEntryCover(withLargePhotosOnly(item.entry))
  const [loadedMeta, setLoadedMeta] = useState(null)

  if (!cover) {
    return (
      <EssentialItem
        articleActivation={articleActivation}
        item={item}
        polyglot={polyglot}
        resolveSource={resolveSource}
        title={title}
      />
    )
  }

  const loaded = loadedMeta?.src === cover.src ? loadedMeta : null
  const aspectRatio = getAspectRatio(loaded?.width ?? cover.width, loaded?.height ?? cover.height)
  const isReady = aspectRatio !== null || loaded !== null
  const shouldCrop = shouldCropLead(aspectRatio)

  const handleLoad = (event) => {
    onLoad(event)
    const { currentTarget } = event
    if (cover.picture?.emptyFallback && currentTarget.currentSrc.startsWith(EMPTY_PICTURE_SRC)) {
      return
    }
    const height = currentTarget.naturalHeight
    const width = currentTarget.naturalWidth
    if (isUnfitLargePhoto({ fileWidth: getLoadedFileWidth(currentTarget), height, width })) {
      onError()
      return
    }
    setLoadedMeta({ height, src: cover.src, width })
  }

  return (
    <li
      className={`home-essentials-item home-essentials-lead ${item.entry.status === "read" ? "read" : "unread"}`}
    >
      <div className="home-essentials-lead-layout">
        <div className="home-essentials-lead-media">
          <ResponsiveCover picture={cover.picture}>
            <img
              alt=""
              decoding="async"
              height={cover.height || undefined}
              sizes={cover.picture?.sizes}
              src={cover.src}
              srcSet={cover.picture?.srcSet}
              width={cover.width || undefined}
              className={classNames("home-essentials-lead-photo", {
                "home-essentials-lead-photo-ready": isReady,
                "home-essentials-lead-photo-cropped": shouldCrop,
              })}
              onError={onError}
              onLoad={handleLoad}
            />
          </ResponsiveCover>
        </div>
        <div className="home-essentials-lead-copy">
          <span aria-hidden="true" className="home-essentials-number">
            {item.number}
          </span>
          <div className="home-essentials-body">
            <a
              {...articleActivation.getPrimaryLinkProps(item.entry)}
              className="home-essentials-title"
            >
              {title}
            </a>
            <EssentialMeta
              articleActivation={articleActivation}
              item={item}
              polyglot={polyglot}
              resolveSource={resolveSource}
            />
          </div>
        </div>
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
        {items.map((item) => {
          const isLead = item.number === 1 && getPhotoSize(item.entry) === PHOTO_SIZES.LARGE
          const Item = isLead ? EssentialLeadItem : EssentialItem
          return (
            <Item
              key={item.entry.id}
              articleActivation={articleActivation}
              item={item}
              polyglot={polyglot}
              resolveSource={resolveSource}
              title={getEditorialTitle(item.entry, polyglot.t("article_card.untitled_article"))}
            />
          )
        })}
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
            {isNative && items.length > 0 && (
              <button
                aria-label={polyglot.t("listen.essentials")}
                className="home-icon-button"
                type="button"
                onClick={() => void listenToEssentials()}
              >
                <IconSound aria-hidden="true" />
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

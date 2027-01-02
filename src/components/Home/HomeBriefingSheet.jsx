import { IconDown, IconUp } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useId, useMemo, useState } from "react"

import AccessibleModal from "@/components/ui/AccessibleModal"
import TimeLabel from "@/components/ui/TimeLabel"
import useSourceNames from "@/hooks/useHomeSourceNames"
import useWindowClass from "@/hooks/useWindowClass"
import bookFoldState from "@/store/bookFoldState"
import { buildHomeBriefingView, indexEntriesById } from "@/utils/home-briefing-view"

import "./HomeBriefing.css"

// Relative publication time with the app's date helper, only for a parseable date.
const BriefingTime = ({ asOf, publishedAt }) => {
  if (!Number.isFinite(Date.parse(publishedAt))) {
    return null
  }
  return <TimeLabel asOf={asOf} value={publishedAt} />
}

const storyTitle = (story, untitled) =>
  typeof story?.title === "string" && story.title.trim() !== "" ? story.title : untitled

// "Read" opens the article in the app's reader exactly as the Essentials list does (the same
// primary-link props). A plain activation navigates, so the sheet closes and hands focus to the
// reader; a modified click keeps the sheet open.
const BriefingReadLink = ({ articleActivation, entry, onNavigate, polyglot, title }) => {
  const linkProps = articleActivation.getPrimaryLinkProps(entry)
  return (
    <a
      {...linkProps}
      aria-label={polyglot.t("home_page.essentials_briefing_read_label", { title })}
      className="home-briefing-action home-briefing-read"
      onClick={(event) => {
        const wasPrevented = event.defaultPrevented
        linkProps.onClick(event)
        if (!wasPrevented && event.defaultPrevented) {
          onNavigate()
        }
      }}
    >
      {polyglot.t("home_page.essentials_briefing_read")}
    </a>
  )
}

// "Open original" only for a validated absolute http(s) URL (resolveBriefingOriginal already
// rejected anything else); it never appears for a null originalUrl.
const BriefingOriginalLink = ({ originalUrl, polyglot, title }) => (
  <a
    aria-label={polyglot.t("home_page.essentials_briefing_open_original_label", { title })}
    className="home-briefing-action home-briefing-original"
    href={originalUrl}
    rel="noopener noreferrer"
    target="_blank"
  >
    {polyglot.t("home_page.essentials_briefing_open_original")}
  </a>
)

const BriefingActions = ({
  articleActivation,
  entriesById,
  entryId,
  onNavigate,
  originalUrl,
  polyglot,
  title,
}) => {
  const entry = entriesById.get(String(entryId))
  return (
    <div className="home-briefing-actions">
      {entry ? (
        <BriefingReadLink
          articleActivation={articleActivation}
          entry={entry}
          polyglot={polyglot}
          title={title}
          onNavigate={onNavigate}
        />
      ) : null}
      {originalUrl ? (
        <BriefingOriginalLink originalUrl={originalUrl} polyglot={polyglot} title={title} />
      ) : null}
    </div>
  )
}

const BriefingStory = ({
  articleActivation,
  asOf,
  entriesById,
  index,
  onNavigate,
  polyglot,
  story,
}) => {
  const [open, setOpen] = useState(false)
  const coverageId = useId()
  const untitled = polyglot.t("article_card.untitled_article")
  const title = storyTitle(story, untitled)
  return (
    <li className="home-briefing-story">
      <span aria-hidden="true" className="home-briefing-number">
        {index + 1}
      </span>
      <div className="home-briefing-story-body">
        <h3 className="home-briefing-story-title">{title}</h3>
        <p className="home-briefing-story-meta">
          <span className="home-briefing-source">{story.sourceLabel}</span>
          {story.categoryLabel ? (
            <span className="home-briefing-category"> · {story.categoryLabel}</span>
          ) : null}
          <span className="home-briefing-time">
            {" · "}
            <BriefingTime asOf={asOf} publishedAt={story.publishedAt} />
          </span>
        </p>
        <BriefingActions
          articleActivation={articleActivation}
          entriesById={entriesById}
          entryId={story.entryId}
          originalUrl={story.originalUrl}
          polyglot={polyglot}
          title={title}
          onNavigate={onNavigate}
        />
        {story.coverage.length > 0 && (
          <>
            <button
              aria-controls={coverageId}
              aria-expanded={open}
              className="home-briefing-coverage-toggle"
              type="button"
              onClick={() => setOpen((value) => !value)}
            >
              {polyglot.t("home_page.essentials_briefing_coverage", {
                smart_count: story.coverage.length,
              })}
              {open ? <IconUp aria-hidden="true" /> : <IconDown aria-hidden="true" />}
            </button>
            {open && (
              <ul className="home-briefing-coverage" id={coverageId}>
                {story.coverage.map((member) => {
                  const memberTitle = storyTitle(member, untitled)
                  return (
                    <li key={member.entryId} className="home-briefing-coverage-item">
                      <p className="home-briefing-coverage-title">{memberTitle}</p>
                      <p className="home-briefing-story-meta">
                        <span className="home-briefing-source">{member.sourceLabel}</span>
                        <span className="home-briefing-time">
                          {" · "}
                          <BriefingTime asOf={asOf} publishedAt={member.publishedAt} />
                        </span>
                      </p>
                      <BriefingActions
                        articleActivation={articleActivation}
                        entriesById={entriesById}
                        entryId={member.entryId}
                        originalUrl={member.originalUrl}
                        polyglot={polyglot}
                        title={memberTitle}
                        onNavigate={onNavigate}
                      />
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </li>
  )
}

/**
 * The read-only "View briefing" sheet: buildDeterministicBriefing of the very items Essentials
 * shows, in the same order. No model request, no Miniflux write and no generated text of any
 * kind — opening the sheet is the only action. Built on AccessibleModal like every Home sheet
 * (HomeSheet), with its own wrapper class so the open book (a MEDIUM window with a vertical fold,
 * the iPhone Duo open flat) pins it to the right page, clear of the crease, the way the Settings
 * sheet is pinned (Main.jsx).
 */
const HomeBriefingSheet = ({
  articleActivation,
  items,
  now,
  onClose,
  open,
  polyglot,
  returnFocusRef,
}) => {
  const bookFold = useStore(bookFoldState)
  const { isMedium } = useWindowClass()
  const bookPage = isMedium && bookFold ? bookFold : null
  const [navigated, setNavigated] = useState(false)
  // The briefing uses the same items and time as Essentials.
  const resolveSource = useSourceNames()
  const briefing = useMemo(
    () =>
      buildHomeBriefingView(items, {
        now,
        resolveSourceName: (entry) => resolveSource(entry).name,
      }),
    [items, now, resolveSource],
  )
  const entriesById = useMemo(() => indexEntriesById(items), [items])
  const title = polyglot.t("home_page.essentials_briefing_title")
  return (
    <AccessibleModal
      restoreFocus
      alignCenter={false}
      className="home-sheet home-briefing-sheet"
      closeLabel={polyglot.t("home_page.sheet_close")}
      dialogLabel={title}
      fallbackFocusSelector=".home-briefing-trigger"
      footer={null}
      returnFocusRef={navigated ? null : returnFocusRef}
      title={<span className="home-sheet-title">{title}</span>}
      visible={open}
      wrapStyle={bookPage ? { "--nf-fold-right": `${bookPage.rightLeft}px` } : undefined}
      afterClose={() => {
        if (navigated) {
          setNavigated(false)
          const content = /** @type {HTMLElement | null} */ (
            document.querySelector(".article-content")
          )
          content?.focus({ preventScroll: true })
        }
      }}
      wrapClassName={classNames("home-sheet-wrapper", "home-briefing-sheet-wrapper", {
        "home-briefing-sheet-wrapper--book-page": Boolean(bookPage),
      })}
      onCancel={onClose}
    >
      <div className="home-briefing-body">
        <p className="home-briefing-subtitle">
          {polyglot.t("home_page.essentials_briefing_subtitle", {
            sources: polyglot.t("home_page.essentials_briefing_sources", {
              smart_count: briefing.sourceCount,
            }),
            categories: polyglot.t("home_page.essentials_briefing_categories", {
              smart_count: briefing.categoryCount,
            }),
          })}
        </p>
        <ol aria-label={title} className="home-briefing-list">
          {briefing.stories.map((story, index) => (
            <BriefingStory
              key={story.entryId ?? index}
              articleActivation={articleActivation}
              asOf={briefing.asOf}
              entriesById={entriesById}
              index={index}
              polyglot={polyglot}
              story={story}
              onNavigate={() => {
                setNavigated(true)
                onClose()
              }}
            />
          ))}
        </ol>
      </div>
    </AccessibleModal>
  )
}

export default HomeBriefingSheet

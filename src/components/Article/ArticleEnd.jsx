import { IconArrowUp, IconLaunch, IconRight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import { useTimeLabels } from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import useReaderCommands from "@/hooks/useReaderCommands"
import getEntryDisplayTitle from "@/utils/entry-display-title"

const NeighborBlock = ({ entry, kind, label, onNavigate, disabled, untitled, ariaLabel }) => {
  const { generateRelativeTime } = useTimeLabels()
  return (
    <button
      aria-label={ariaLabel}
      className={`article-end__block article-end__block--${kind}`}
      data-testid={`article-end-${kind}`}
      disabled={disabled}
      type="button"
      onClick={onNavigate}
    >
      <span className="article-end__text">
        <span className="article-end__kind">{label}</span>
        {entry && (
          <>
            <span className="article-end__title">
              {getEntryDisplayTitle(entry.title, untitled)}
            </span>
            <span className="article-end__meta">
              {[entry.feed?.title, generateRelativeTime(entry.published_at)]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </>
        )}
      </span>
      {entry?.coverSource && (
        <img alt="" className="article-end__thumb" loading="lazy" src={entry.coverSource} />
      )}
      <IconRight aria-hidden="true" className="article-end__chevron" />
    </button>
  )
}

/**
 * Immersive reader: one soft "Next: <title>" card. Pulling up past the end fills it (the pull's
 * progress, 0–1); a tap or Enter opens the next story too, so the gesture is never the only way.
 */
const NextCard = ({ ariaLabel, disabled, entry, hint, label, onNavigate, pull, untitled }) => (
  <button
    aria-label={ariaLabel}
    className="article-end__next-card"
    data-armed={pull.armed || undefined}
    data-testid="article-end-next"
    disabled={disabled}
    style={{ "--pull-progress": pull.progress }}
    type="button"
    onClick={onNavigate}
  >
    <span aria-hidden="true" className="article-end__next-meter" />
    {entry?.coverSource && (
      <img alt="" className="article-end__next-thumb" loading="lazy" src={entry.coverSource} />
    )}
    <span className="article-end__next-text">
      <span className="article-end__next-kicker">
        {label}
        {entry && ":"}
      </span>
      {entry && (
        <span className="article-end__next-title">
          {getEntryDisplayTitle(entry.title, untitled)}
        </span>
      )}
      <span className="article-end__next-hint">{hint}</span>
    </span>
    <IconArrowUp aria-hidden="true" className="article-end__next-chevron" />
  </button>
)

/**
 * End of the article: link to the original, then large Next / Previous blocks. Next comes first in the
 * DOM (stacked on phones); from 600px the blocks sit side by side with Previous on the start side.
 */
const ArticleEnd = ({ pull = null, sourceName, sourceUrl, style, variant = "classic" }) => {
  const { polyglot } = useStore(polyglotState)
  const {
    exitDetailView,
    canNavigateNext,
    canNavigatePrevious,
    isResolving,
    navigateToNextArticle,
    navigateToPreviousArticle,
    nextEntry,
    previousEntry,
  } = useReaderCommands()
  const untitled = polyglot.t("article_card.untitled_article")

  const describe = (kind, entry) => {
    const label = polyglot.t(
      variant === "immersive" && kind === "next" ? "reader.footer.next" : `reader_chrome.${kind}`,
    )
    const title = entry ? getEntryDisplayTitle(entry.title, untitled) : ""
    return { label, ariaLabel: title ? `${label}: ${title}` : undefined }
  }

  return (
    <footer
      className={variant === "immersive" ? "article-end imm-footer" : "article-end"}
      style={style}
    >
      {(sourceUrl || sourceName) && (
        <div className="article-end__foot">
          {sourceName ? (
            <span className="article-end__from">
              {polyglot.t("reader_chrome.from_source", { source: sourceName })}
            </span>
          ) : (
            <span />
          )}
          {sourceUrl && (
            <a
              className="article-end__original"
              href={sourceUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              <span>{polyglot.t("reader_chrome.open_original")}</span>
              <IconLaunch aria-hidden="true" />
            </a>
          )}
        </div>
      )}
      {variant === "immersive" && (
        <nav
          aria-label={polyglot.t("reader_chrome.more_stories")}
          className="article-end__nav article-end__nav--immersive"
        >
          <button className="article-end__done" type="button" onClick={() => exitDetailView()}>
            {polyglot.t("reader.footer.done")}
          </button>
          {canNavigateNext && (
            <NextCard
              {...describe("next", nextEntry)}
              disabled={isResolving}
              entry={nextEntry}
              hint={polyglot.t("reader_chrome.pull_for_next")}
              pull={pull ?? { armed: false, progress: 0 }}
              untitled={untitled}
              onNavigate={navigateToNextArticle}
            />
          )}
          {canNavigatePrevious && (
            <button
              aria-label={describe("previous", previousEntry).ariaLabel}
              className="article-end__previous-link"
              data-testid="article-end-previous"
              disabled={isResolving}
              type="button"
              onClick={navigateToPreviousArticle}
            >
              {polyglot.t("reader_chrome.previous")}
            </button>
          )}
        </nav>
      )}
      {variant !== "immersive" && (canNavigateNext || canNavigatePrevious) && (
        <nav aria-label={polyglot.t("reader_chrome.more_stories")} className="article-end__nav">
          {canNavigateNext && (
            <NeighborBlock
              {...describe("next", nextEntry)}
              disabled={isResolving}
              entry={nextEntry}
              kind="next"
              untitled={untitled}
              onNavigate={navigateToNextArticle}
            />
          )}
          {canNavigatePrevious && (
            <NeighborBlock
              {...describe("previous", previousEntry)}
              disabled={isResolving}
              entry={previousEntry}
              kind="previous"
              untitled={untitled}
              onNavigate={navigateToPreviousArticle}
            />
          )}
        </nav>
      )}
    </footer>
  )
}

export default ArticleEnd

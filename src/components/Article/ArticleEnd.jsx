import { IconLaunch, IconRight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import useReaderCommands from "@/hooks/useReaderCommands"
import { generateRelativeTime } from "@/utils/date"
import getEntryDisplayTitle from "@/utils/entry-display-title"

const NeighborBlock = ({ entry, kind, label, onNavigate, disabled, untitled, ariaLabel }) => (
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
          <span className="article-end__title">{getEntryDisplayTitle(entry.title, untitled)}</span>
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

/**
 * End of the article: link to the original, then large Next / Previous blocks. Next comes first in the
 * DOM (stacked on phones); from 600px the blocks sit side by side with Previous on the start side.
 */
const ArticleEnd = ({ sourceName, sourceUrl, style }) => {
  const { polyglot } = useStore(polyglotState)
  const {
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
    const label = polyglot.t(`reader_chrome.${kind}`)
    const title = entry ? getEntryDisplayTitle(entry.title, untitled) : ""
    return { label, ariaLabel: title ? `${label}: ${title}` : undefined }
  }

  return (
    <footer className="article-end" style={style}>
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
      {(canNavigateNext || canNavigatePrevious) && (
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

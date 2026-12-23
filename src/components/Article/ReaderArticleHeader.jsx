import { Tag, Typography } from "@arco-design/web-react"
import { Link } from "react-router"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import useDateLabels from "@/hooks/useDateLabels"

const ReaderArticleHeader = ({
  activeContent,
  articleDoi,
  articleTitleId,
  categoryId,
  categoryTitle,
  displayTitle,
  fontFamily,
  immersive,
  navigate,
  readerSourceIdentity,
  resolvedFeed,
  responsiveMaxWidth,
  showFeedIcon,
  sourceFeedPath,
  sourceUrl,
  titleAlignment,
}) => {
  // eslint-disable-next-line react-compiler/react-compiler -- Not compiled before the split either: measured, and not worth its size (roadmap, 2026-12-23).
  "use no memo"

  const { formatShortDate, generateReadingTime } = useDateLabels()
  const metaParts = [
    activeContent.author,
    formatShortDate(activeContent.published_at),
    generateReadingTime(activeContent.reading_time),
  ].filter(Boolean)

  // Every meta item carries a LEADING separator, the first item included. The inner row hangs
  // inline-start by one separator width into the clipped outer box (ReaderChrome.css), so the
  // separator of whichever item opens a visual line is never visible: no line starts or ends with
  // a "·". The separators are aria-hidden, so screen readers still get the items only, no dots.
  // Each item's text sits in its own span, so an item wider than the whole line can break inside
  // itself instead of being clipped (ReaderChrome.css).
  const metaSeparator = (
    <span aria-hidden="true" className="article-meta-separator">
      ·
    </span>
  )

  const articleHeader = (
    <div
      className="article-header"
      data-title-align={immersive ? "left" : titleAlignment}
      style={immersive ? undefined : { maxWidth: responsiveMaxWidth, textAlign: titleAlignment }}
    >
      <div className="article-header-column">
        <Typography.Title
          className="article-title"
          heading={1}
          id={articleTitleId}
          style={{ fontFamily: fontFamily }}
        >
          {sourceUrl ? (
            <a href={sourceUrl} rel="noopener noreferrer" target="_blank">
              {displayTitle}
            </a>
          ) : (
            displayTitle
          )}
        </Typography.Title>
        <div className="article-meta-line">
          <div className="article-meta-row">
            {readerSourceIdentity.displayName && (
              <div className="article-source">
                {metaSeparator}
                {sourceFeedPath ? (
                  <Link className="article-source-link" to={sourceFeedPath}>
                    {showFeedIcon && <FeedSourceMark feed={resolvedFeed} size={16} />}
                    <span className="article-source-copy">
                      <span className="article-source-name">
                        {readerSourceIdentity.displayName}
                      </span>
                      {readerSourceIdentity.secondaryHostname && (
                        <span className="article-source-host">
                          {readerSourceIdentity.secondaryHostname}
                        </span>
                      )}
                    </span>
                  </Link>
                ) : (
                  <div className="article-source-link article-source-link--static">
                    {showFeedIcon && <FeedSourceMark feed={resolvedFeed} size={16} />}
                    <span className="article-source-copy">
                      <span className="article-source-name">
                        {readerSourceIdentity.displayName}
                      </span>
                      {readerSourceIdentity.secondaryHostname && (
                        <span className="article-source-host">
                          {readerSourceIdentity.secondaryHostname}
                        </span>
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
            {metaParts.map((part) => (
              <span key={part} className="article-date">
                {metaSeparator}
                <span className="article-meta-text">{part}</span>
              </span>
            ))}
          </div>
        </div>
        {categoryId && categoryTitle && (
          <div className="article-meta">
            <Typography.Text>
              <Tag
                size="small"
                style={{ cursor: "pointer" }}
                onClick={() => navigate(`/category/${categoryId}`)}
              >
                {categoryTitle}
              </Tag>
            </Typography.Text>
          </div>
        )}
        {articleDoi && (
          <div className="article-doi">
            <Typography.Text>
              DOI:{" "}
              <a href={activeContent.url} rel="noreferrer" target="_blank">
                {activeContent.url}
              </a>
            </Typography.Text>
          </div>
        )}
      </div>
    </div>
  )

  return articleHeader
}

export default ReaderArticleHeader

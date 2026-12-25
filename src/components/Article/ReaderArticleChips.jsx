import { IconFolder, IconRight } from "@arco-design/web-react/icon"
import { Link } from "react-router"

import FeedSourceMark from "@/components/ui/FeedSourceMark"

const Chevron = () => <IconRight aria-hidden="true" className="article-chip__chevron" />

// The source chip and the folder chip under the headline (ReaderChrome.css). Each is a link to its
// list; a source with no list is a plain chip without a chevron. Names wrap, never ellipsize.
const ReaderArticleChips = ({
  categoryId,
  categoryTitle,
  readerSourceIdentity,
  resolvedFeed,
  showFeedIcon,
  sourceFeedPath,
}) => {
  const { displayName, secondaryHostname } = readerSourceIdentity
  const hasFolder = Boolean(categoryId && categoryTitle)

  if (!displayName && !hasFolder) {
    return null
  }

  const source = (
    <>
      {showFeedIcon && <FeedSourceMark feed={resolvedFeed} size={16} />}
      <span className="article-source-copy">
        <span className="article-source-name">{displayName}</span>
        {secondaryHostname && <span className="article-source-host">{secondaryHostname}</span>}
      </span>
    </>
  )

  return (
    <div className="article-chips">
      {displayName &&
        (sourceFeedPath ? (
          <Link
            className="article-chip article-source-link"
            data-testid="reader-source-chip"
            to={sourceFeedPath}
          >
            {source}
            <Chevron />
          </Link>
        ) : (
          <div
            className="article-chip article-source-link article-source-link--static"
            data-testid="reader-source-chip"
          >
            {source}
          </div>
        ))}
      {hasFolder && (
        <Link
          className="article-chip article-chip--folder"
          data-testid="reader-folder-chip"
          to={`/category/${categoryId}`}
        >
          <IconFolder aria-hidden="true" />
          <span className="article-chip__name">{categoryTitle}</span>
          <Chevron />
        </Link>
      )}
    </div>
  )
}

export default ReaderArticleChips

import AiShortVersionSource from "./AiShortVersionSource"
import ArticleSummaryResult from "./ArticleSummaryResult"
import DeviceSummary from "./DeviceSummary"
import { ShortcutSummaryResult, ShortcutSummaryWaiting } from "./ShortcutSummary"

import summaryErrorMessageKey, { shownErrorCode } from "@/utils/article-summary-errors"

import "./ArticleSummaryStates.css"

/**
 * What a summary request shows once asked: loading, the error and unavailable notices, or the
 * result. Shared by the reader's summary section and the Morning Edition summary sheet, so both
 * say the same thing for the same state. `articleSummary` is the useArticleSummary result.
 */
const ArticleSummaryStates = ({
  articleSummary,
  entry = null,
  getArticleBody = null,
  onJumpToParagraph = null,
  polyglot,
  userId = null,
}) => (
  <>
    {articleSummary.notice === "shortcut_not_apple" && (
      <p className="article-intelligence-summary__status" role="status">
        {polyglot.t("article_intelligence.shortcut_not_apple")}
      </p>
    )}
    {articleSummary.status === "shortcut_waiting" && (
      <ShortcutSummaryWaiting articleSummary={articleSummary} polyglot={polyglot} />
    )}
    {articleSummary.shortcutResult && (
      <ShortcutSummaryResult
        polyglot={polyglot}
        result={articleSummary.shortcutResult}
        provenance={polyglot.t(
          articleSummary.shortcutDevice === "ipad"
            ? "article_intelligence.shortcut_provenance_ipad"
            : "article_intelligence.shortcut_provenance",
          { name: articleSummary.shortcutName },
        )}
      />
    )}
    {articleSummary.deviceResult && (
      <DeviceSummary
        name={articleSummary.deviceName}
        polyglot={polyglot}
        text={articleSummary.deviceResult}
        writing={articleSummary.status === "loading"}
      />
    )}
    {articleSummary.status === "loading" && (
      <p aria-live="polite" className="article-intelligence-summary__status" role="status">
        {polyglot.t(
          articleSummary.provenance === "device"
            ? "article_intelligence.device_loading"
            : "article_intelligence.loading",
        )}
      </p>
    )}
    {articleSummary.status === "error" && (
      <p aria-live="polite" className="article-intelligence-summary__error" role="status">
        {polyglot.t(summaryErrorMessageKey(articleSummary.errorCode))}
        {shownErrorCode(articleSummary.errorCode) && (
          <span className="article-intelligence-summary__error-code">
            {" "}
            {polyglot.t("article_intelligence.error_code", {
              code: articleSummary.errorCode,
            })}
          </span>
        )}
      </p>
    )}
    {articleSummary.status === "model_unavailable" && (
      <p aria-live="polite" className="article-intelligence-summary__error" role="status">
        {polyglot.t("article_intelligence.model_unavailable_error")}
      </p>
    )}
    {(articleSummary.status === "insufficient" || articleSummary.status === "unavailable") && (
      <p aria-live="polite" className="article-intelligence-summary__status" role="status">
        {polyglot.t(
          articleSummary.status === "insufficient"
            ? "article_intelligence.insufficient"
            : "article_intelligence.unavailable",
        )}
        {articleSummary.status === "unavailable" && articleSummary.unavailableReason && (
          <>
            {" "}
            {polyglot.t(
              `article_intelligence.unavailable_reason_${articleSummary.unavailableReason}`,
            )}{" "}
            {polyglot.t("article_intelligence.error_code", {
              code: articleSummary.unavailableReason,
            })}
          </>
        )}
      </p>
    )}
    {articleSummary.summary &&
      (articleSummary.status === "partial" || articleSummary.status === "complete") && (
        <>
          <ArticleSummaryResult
            accountFailure={articleSummary.accountFailure}
            entry={entry}
            getArticleBody={getArticleBody}
            modelLabel={articleSummary.modelLabel}
            modelLabels={articleSummary.modelLabels}
            polyglot={polyglot}
            summary={articleSummary.summary}
            userId={userId}
            onJumpToParagraph={onJumpToParagraph}
          />
          {articleSummary.fromShortVersion && (
            <AiShortVersionSource
              polyglot={polyglot}
              onRedo={() => void articleSummary.redoWithFullText()}
            />
          )}
        </>
      )}
  </>
)

export default ArticleSummaryStates

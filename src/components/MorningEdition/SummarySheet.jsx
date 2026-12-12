import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"

import ArticleSummaryStates from "@/components/Article/ArticleSummaryStates"
import AccessibleModal from "@/components/ui/AccessibleModal"
import useArticleSummary from "@/hooks/useArticleSummary"
import { polyglotState } from "@/hooks/useLanguage"
import { dataState } from "@/store/dataState"
import getEntryDisplayTitle from "@/utils/entry-display-title"

// The sheet's tokens (--me-*) live there; the reader opens it without the Morning view loaded.
import "./morning-edition.css"
import "./SummarySheet.css"

/**
 * The summary of one story in a bottom sheet (a dialog). It runs the same summary path as the
 * reader (useArticleSummary: consent, model routing, cache and errors) and shows its states with
 * the reader's own ArticleSummaryStates. Nothing is sent before the reader asks: with automatic
 * summaries off the sheet first says what a tap sends; with them on (consent given) it starts.
 */
const SummaryBody = ({ entry, inReader, onLater, onRead, polyglot }) => {
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const articleSummary = useArticleSummary({
    activeContent: entry,
    routeEntryId: entry.id,
    sessionRevision,
  })
  const { autoOnOpen, canSummarize, status, summarize } = articleSummary
  const startedRef = useRef(false)

  useEffect(() => {
    if (canSummarize && autoOnOpen && status === "idle" && !startedRef.current) {
      startedRef.current = true
      void summarize()
    }
  }, [autoOnOpen, canSummarize, status, summarize])

  const isLoading = status === "loading"
  const canRetry = status === "error" || status === "model_unavailable"
  const source = entry.feed?.title

  return (
    <>
      <p className="summary-sheet__provenance" data-engine={articleSummary.provenance}>
        {articleSummary.provenance === "shortcut"
          ? polyglot.t(
              `morning_edition.summary_provenance_shortcut_${articleSummary.shortcutDevice}`,
            )
          : polyglot.t("morning_edition.summary_provenance")}
      </p>
      <h3 className="summary-sheet__headline">
        {getEntryDisplayTitle(entry.title, polyglot.t("article_card.untitled_article"))}
      </h3>
      {source && <p className="summary-sheet__source">{source}</p>}
      <section
        aria-busy={isLoading || undefined}
        aria-label={polyglot.t("article_intelligence.title")}
        className="summary-sheet__summary"
      >
        {canSummarize ? (
          <>
            {(status === "idle" || canRetry) && !articleSummary.shortcutResult && (
              <div className="summary-sheet__ask">
                <button
                  className="summary-sheet__summarize"
                  type="button"
                  onClick={() => void summarize()}
                >
                  {polyglot.t(
                    canRetry ? "article_intelligence.retry" : "article_intelligence.action",
                  )}
                </button>
                {status === "idle" && (
                  <p className="summary-sheet__notice">
                    {articleSummary.engine === "shortcut"
                      ? polyglot.t("article_intelligence.shortcut_transfer_notice", {
                          name: articleSummary.shortcutName,
                        })
                      : polyglot.t("article_intelligence.transfer_notice")}
                  </p>
                )}
              </div>
            )}
            <ArticleSummaryStates articleSummary={articleSummary} polyglot={polyglot} />
          </>
        ) : (
          <p className="summary-sheet__notice" role="status">
            {polyglot.t(
              inReader
                ? "morning_edition.summary_unavailable_reader"
                : "morning_edition.summary_unavailable",
            )}
          </p>
        )}
      </section>
      <div className="summary-sheet__actions">
        <button
          className="summary-sheet__button summary-sheet__button--primary"
          type="button"
          onClick={onRead}
        >
          {polyglot.t("morning_edition.summary_read")}
        </button>
        {onLater && (
          <button className="summary-sheet__button" type="button" onClick={onLater}>
            {polyglot.t("morning_edition.summary_later")}
          </button>
        )}
      </div>
    </>
  )
}

/**
 * Props:
 * - `entry`: the story (a prepared Miniflux entry) or null; the sheet is open while it is set.
 * - `onClose()`: close without a decision (close button, Esc, backdrop).
 * - `onRead()`: "Read the article" — the caller opens it.
 * - `onLater()`: optional "Later" — the caller saves it; omit to hide the button.
 * - `returnFocusRef`: where focus goes when the sheet closes (defaults to where it was).
 * - `inReader`: opened over the article itself (the reader's hold-to-summarize), so the copy does
 *   not send the reader to open it. Defaults to false (Morning Edition).
 */
const SummarySheet = ({ entry, inReader = false, onClose, onLater, onRead, returnFocusRef }) => {
  const { polyglot } = useStore(polyglotState)
  // Keep the last story while the sheet animates out.
  const [shownEntry, setShownEntry] = useState(entry)
  if (entry && entry !== shownEntry) {
    setShownEntry(entry)
  }

  return (
    <AccessibleModal
      maskClosable
      unmountOnExit
      className="summary-sheet"
      closeLabel={polyglot.t("morning_edition.summary_close")}
      dialogLabel={polyglot.t("morning_edition.summary_title")}
      footer={null}
      returnFocusRef={returnFocusRef}
      title={polyglot.t("morning_edition.summary_title")}
      visible={Boolean(entry)}
      wrapClassName="summary-sheet-wrap"
      onCancel={onClose}
    >
      {shownEntry && (
        <SummaryBody
          key={shownEntry.id}
          entry={shownEntry}
          inReader={inReader}
          polyglot={polyglot}
          onLater={onLater}
          onRead={onRead}
        />
      )}
    </AccessibleModal>
  )
}

export default SummarySheet

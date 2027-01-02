import { useStore } from "@nanostores/react"
import { useId, useLayoutEffect, useRef, useState } from "react"

import PhoneSummarySetup, { SummarySettingsButton } from "./PhoneSummarySetup"

import ArticleSummaryStates from "@/components/Article/ArticleSummaryStates"
import AccessibleModal from "@/components/ui/AccessibleModal"
import SheetScrollFade from "@/components/ui/SheetScrollFade"
import useArticleSummary from "@/hooks/useArticleSummary"
import { polyglotState } from "@/hooks/useLanguage"
import { isNative } from "@/platform/runtime"
import { dataState } from "@/store/dataState"
import { startsSummaryOnOpen } from "@/utils/article-summary-consent"
import { isAccountFailure } from "@/utils/article-summary-errors"
import getEntryDisplayTitle from "@/utils/entry-display-title"

// The sheet's tokens (--me-*) live there; the reader opens it without the Morning view loaded.
import "./morning-edition.css"
import "./SummarySheet.css"

/**
 * The summary of one story in a bottom sheet (a dialog): the reader's one summary surface, and
 * Morning Edition's. It runs the reader's summary path (useArticleSummary: model routing, cache
 * and errors) and shows its states with ArticleSummaryStates. The tap that opened it (Summarize, a
 * held press, S) is the consent: the summary starts at once, with no second tap. Nothing is sent
 * before such a tap.
 *
 * @param {{ articleSummary: Object, entry: Object, getArticleBody?: (() => Element | null) | null,
 *   inReader: boolean, onClose: () => void,
 *   onJumpToParagraph?: ((target: HTMLElement) => void) | null, onLater?: () => void,
 *   onRead: () => void, polyglot: Object, savedScrollRef?: Object | null,
 *   userId?: number | null }} props
 */
const SummaryView = ({
  articleSummary,
  entry,
  getArticleBody,
  inReader,
  onClose,
  onJumpToParagraph,
  onLater,
  onRead,
  polyglot,
  savedScrollRef,
  userId,
}) => {
  const { canSummarize, otherEngine, status, summarize } = articleSummary
  const isLoading = status === "loading"
  const needsSetup = isNative && !canSummarize
  // No answer from the server's model: ask again or choose another one.
  const accountFailed = isAccountFailure(articleSummary.errorCode)
  const needsModel =
    ["model_unavailable", "unavailable"].includes(status) ||
    articleSummary.errorCode === "SUMMARY_BUSY" ||
    accountFailed
  const canRetry = (status === "error" || needsModel) && !accountFailed
  const canWriteAgain = status === "complete" && articleSummary.provenance === "device"
  const source = entry.feed?.title
  const headlineId = useId()
  const bodyRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const scrollKey = `${entry.id}:${articleSummary.summary?.request_id ?? articleSummary.summary?.summary?.slice(0, 24) ?? "pending"}`

  useLayoutEffect(() => {
    const body = bodyRef.current
    const savedScroll = savedScrollRef?.current
    if (!body || !savedScroll) {
      return
    }
    body.scrollTop = savedScroll.get(scrollKey) ?? 0
  }, [savedScrollRef, scrollKey])

  return (
    <>
      {/* Only the text scrolls: the sheet's buttons stay whole at its foot. It takes the focus, so
          that the keys can scroll it. */}
      <div
        ref={bodyRef}
        aria-labelledby={headlineId}
        className="summary-sheet__body"
        role="group"
        tabIndex={0}
        onScroll={() => {
          if (bodyRef.current && savedScrollRef?.current) {
            savedScrollRef.current.set(scrollKey, bodyRef.current.scrollTop)
          }
        }}
      >
        {/* Over its own story the headline is not shown again; it still names the group. */}
        <h3
          id={headlineId}
          className={
            inReader ? "summary-sheet__headline visually-hidden" : "summary-sheet__headline"
          }
        >
          {getEntryDisplayTitle(entry.title, polyglot.t("article_card.untitled_article"))}
        </h3>
        {!inReader && source && <p className="summary-sheet__source">{source}</p>}
        <section
          aria-busy={isLoading || undefined}
          aria-label={polyglot.t("article_intelligence.title")}
          className="summary-sheet__summary"
          data-engine={articleSummary.provenance}
        >
          {canSummarize ? (
            <>
              {(status === "idle" || canRetry) && !articleSummary.shortcutResult && (
                <div className="summary-sheet__ask">
                  <button
                    className="summary-sheet__summarize"
                    type="button"
                    onClick={() => void (canRetry ? articleSummary.summarizeAgain() : summarize())}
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
                        : polyglot.t(
                            articleSummary.engine === "device"
                              ? "article_intelligence.device_notice"
                              : "article_intelligence.transfer_notice",
                          )}
                    </p>
                  )}
                </div>
              )}
              <ArticleSummaryStates
                articleSummary={articleSummary}
                entry={entry}
                getArticleBody={getArticleBody}
                polyglot={polyglot}
                userId={userId}
                onJumpToParagraph={onJumpToParagraph}
              />
              {(canWriteAgain || otherEngine || needsModel) && (
                <div className="summary-sheet__engines">
                  {canWriteAgain && (
                    <button
                      className="summary-sheet__engine"
                      type="button"
                      onClick={() => void articleSummary.summarizeAgain()}
                    >
                      {polyglot.t("article_intelligence.write_again")}
                    </button>
                  )}
                  {otherEngine && (
                    <button
                      className="summary-sheet__engine"
                      type="button"
                      onClick={() => void articleSummary.summarizeWithOther()}
                    >
                      {polyglot.t(`article_intelligence.use_${otherEngine}`)}
                    </button>
                  )}
                  {(canWriteAgain || needsModel) && (
                    <SummarySettingsButton
                      label={polyglot.t(
                        needsModel
                          ? "article_intelligence.choose_model"
                          : "article_intelligence.device_priorities",
                      )}
                      onLeave={onClose}
                    />
                  )}
                </div>
              )}
            </>
          ) : needsSetup ? (
            <PhoneSummarySetup polyglot={polyglot} onLeave={onClose} />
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
        <SheetScrollFade scrollerSelector=".summary-sheet__body" />
      </div>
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

// Morning Edition: the story on the card is not the reader's open article, so the sheet runs its
// own summary for it and starts it as it opens.
/**
 * @param {{ entry: Object, inReader: boolean, polyglot: Object, savedScrollRef: Object | null,
 *   onClose: () => void, onLater?: () => void, onRead: () => void }} props
 */
const OwnSummaryBody = ({ entry, ...props }) => {
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const articleSummary = useArticleSummary({
    activeContent: entry,
    routeEntryId: entry.id,
    sessionRevision,
  })
  const { canSummarize, engine, status, summarize } = articleSummary
  const startedRef = useRef(false)
  // Before paint, so the sheet opens on the summary loading, not on a Summarize button.
  useLayoutEffect(() => {
    if (!startedRef.current && startsSummaryOnOpen({ canSummarize, engine, status })) {
      startedRef.current = true
      void summarize()
    }
  }, [canSummarize, engine, status, summarize])
  return <SummaryView articleSummary={articleSummary} entry={entry} {...props} />
}

/**
 * Props:
 * - `entry`: the story (a prepared Miniflux entry) or null; the sheet is open while it is set.
 * - `onClose()`: close without a decision (close button, Esc, backdrop).
 * - `onRead()`: "Read the article" — the caller opens it.
 * - `onLater()`: optional "Later" — the caller saves it; omit to hide the button.
 * - `returnFocusRef`: where focus goes when the sheet closes (defaults to where it was).
 * - `inReader`: opened over the article itself (the reader's Summarize or hold), so the copy does
 *   not send the reader to open it. Defaults to false (Morning Edition).
 * - `articleSummary`: the reader's own summary (useArticleSummary) for `entry`, already started by
 *   the tap that opened the sheet. Without it the sheet runs and starts its own (Morning Edition).
 *
 * @param {{ articleSummary?: Object | null, entry: Object | null,
 *   getArticleBody?: (() => Element | null) | null, inReader?: boolean, onAfterClose?: () => void,
 *   onClose: () => void, onJumpToParagraph?: ((target: HTMLElement) => void) | null,
 *   onLater?: () => void, onRead: () => void, returnFocusRef?: Object, onRightPage?: boolean,
 *   userId?: number | null }} props
 */
const SummarySheet = ({
  articleSummary,
  entry,
  getArticleBody = null,
  inReader = false,
  onAfterClose,
  onClose,
  onJumpToParagraph = null,
  onLater,
  onRead,
  returnFocusRef,
  onRightPage = false,
  userId = null,
}) => {
  const { polyglot } = useStore(polyglotState)
  const scrollPositionsRef = useRef(/** @type {Map<string, number>} */ (new Map()))
  // Keep the last story, and its page of the open book, while the sheet animates out.
  const [shownEntry, setShownEntry] = useState(entry)
  const [shownOnRight, setShownOnRight] = useState(onRightPage)
  const [wasOpen, setWasOpen] = useState(Boolean(entry))
  const [restoreFocusOnClose, setRestoreFocusOnClose] = useState(true)
  const isOpen = Boolean(entry)
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen)
    if (isOpen) {
      setRestoreFocusOnClose(true)
    }
  }
  if (entry && onRightPage !== shownOnRight) {
    setShownOnRight(onRightPage)
  }
  if (entry && entry !== shownEntry) {
    setShownEntry(entry)
  }

  const handleJumpToParagraph = onJumpToParagraph
    ? (target) => {
        setRestoreFocusOnClose(false)
        onJumpToParagraph(target)
      }
    : null

  return (
    <AccessibleModal
      maskClosable
      unmountOnExit
      afterClose={onAfterClose}
      className="summary-sheet"
      closeLabel={polyglot.t("morning_edition.summary_close")}
      dialogLabel={polyglot.t("morning_edition.summary_title")}
      footer={null}
      restoreFocus={restoreFocusOnClose}
      returnFocusRef={returnFocusRef}
      title={polyglot.t("morning_edition.summary_title")}
      visible={Boolean(entry)}
      wrapClassName={`summary-sheet-wrap${inReader || shownOnRight ? " summary-sheet-wrap--right" : ""}`}
      onCancel={onClose}
    >
      {shownEntry &&
        (articleSummary ? (
          <SummaryView
            articleSummary={articleSummary}
            entry={shownEntry}
            getArticleBody={getArticleBody}
            inReader={inReader}
            polyglot={polyglot}
            savedScrollRef={inReader ? scrollPositionsRef : null}
            userId={userId}
            onClose={onClose}
            onJumpToParagraph={handleJumpToParagraph}
            onLater={onLater}
            onRead={onRead}
          />
        ) : (
          <OwnSummaryBody
            key={shownEntry.id}
            entry={shownEntry}
            inReader={inReader}
            polyglot={polyglot}
            savedScrollRef={inReader ? scrollPositionsRef : null}
            onClose={onClose}
            onLater={onLater}
            onRead={onRead}
          />
        ))}
    </AccessibleModal>
  )
}

export default SummarySheet

import { useCallback, useEffect, useRef, useState } from "react"

import useEntryActions from "@/hooks/useEntryActions"
import useHoldToSummarize from "@/hooks/useHoldToSummarize"
import { isNative } from "@/platform/runtime"
import { markShortcutResultShown } from "@/store/shortcutSummaryState"
import { startsSummaryOnOpen } from "@/utils/article-summary-consent"
import { isReaderHoldEnabled } from "@/utils/hold-to-summarize"

const useReaderSummarySheet = ({
  activeContent,
  articleSummary,
  isArticleBodyPending,
  isPhotoSliderVisible,
  scrollContainerRef,
}) => {
  // eslint-disable-next-line react-compiler/react-compiler -- Not compiled before the split either: measured, and not worth its size (roadmap, 2026-12-23).
  "use no memo"

  // The summary sheet is the reader's one summary surface. Summarize (the reader bar, its compact
  // bar or More sheet) and hold-to-summarize (touch and pen: a held press in the reading column)
  // open it, and that tap is the consent: the summary is sent at once and shown there. Nothing is
  // summarized, sent or shown when an article opens. Like the button, the hold exists only while
  // this article can be summarized: without AI a held finger does nothing. The phone app always has
  // both: where nothing can write yet, the sheet says what is missing.
  const canOpenSummary = articleSummary.canSummarize || isNative
  const [holdSummaryEntryId, setHoldSummaryEntryId] = useState(null)
  // Loaded on first use, then kept mounted so closing animates out and hands focus back to the
  // control that opened it.
  const [isSummarySheetLoaded, setIsSummarySheetLoaded] = useState(false)
  const getHoldElement = useCallback(
    () => scrollContainerRef.current?.getScrollElement(),
    [scrollContainerRef],
  )
  const {
    canSummarize: summaryCanStart,
    engine: summaryEngine,
    status: summaryStatus,
    summarize: startSummary,
  } = articleSummary
  // `insideTap`: called from the tap's own click, where a Shortcut may open (see
  // startsSummaryOnOpen); a held press fires while the finger is still down.
  const openSummarySheet = useCallback(
    (insideTap) => {
      setIsSummarySheetLoaded(true)
      setHoldSummaryEntryId(activeContent.id)
      if (
        startsSummaryOnOpen({
          canSummarize: summaryCanStart,
          engine: summaryEngine,
          insideTap,
          status: summaryStatus,
        })
      ) {
        void startSummary()
      }
    },
    [activeContent.id, startSummary, summaryCanStart, summaryEngine, summaryStatus],
  )
  const tapSummarize = useCallback(() => openSummarySheet(true), [openSummarySheet])
  const holdSummarize = useCallback(() => openSummarySheet(false), [openSummarySheet])
  const closeHoldSummary = useCallback(() => setHoldSummaryEntryId(null), [])
  const { handleToggleStarred } = useEntryActions()
  // "Later" saves the article (stars it); an article already saved has nothing to add.
  const saveHoldSummaryForLater = activeContent.starred
    ? undefined
    : () => {
        handleToggleStarred(activeContent)
        closeHoldSummary()
      }
  const hold = useHoldToSummarize({
    enabled: isReaderHoldEnabled({
      bodyPending: isArticleBodyPending,
      canSummarize: canOpenSummary,
      photoSliderVisible: isPhotoSliderVisible,
    }),
    getElement: getHoldElement,
    onHold: holdSummarize,
  })
  // The sheet belongs to the article it was opened on: moving to another one closes it.
  const holdSummaryEntry = holdSummaryEntryId === activeContent.id ? activeContent : null

  // The Shortcut's x-callback answer to this article opens the sheet by itself when the reader
  // comes back to it: only the answer that already arrived is shown — nothing is sent or launched
  // (the tap on Summarize was the consent). Any other article opens without a sheet. The sheet
  // opens by itself at most once per answer: the shown marker is persisted with the answer, so a
  // reload does not open it again.
  const { pendingShortcutReturn } = articleSummary
  const autoShownReceivedAtRef = useRef(0)
  useEffect(() => {
    if (
      !pendingShortcutReturn ||
      pendingShortcutReturn.receivedAt <= autoShownReceivedAtRef.current
    ) {
      return
    }
    autoShownReceivedAtRef.current = pendingShortcutReturn.receivedAt
    // Consume the answer for the auto-open (persisted, so it survives a reload).
    markShortcutResultShown(activeContent.id, pendingShortcutReturn.receivedAt)
    setIsSummarySheetLoaded(true)
    setHoldSummaryEntryId(activeContent.id)
  }, [pendingShortcutReturn, activeContent.id])
  return {
    canOpenSummary,
    closeHoldSummary,
    hold,
    holdSummaryEntry,
    isSummarySheetLoaded,
    saveHoldSummaryForLater,
    tapSummarize,
  }
}

export default useReaderSummarySheet

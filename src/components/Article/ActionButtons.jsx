import { IconFullscreen, IconFullscreenExit, IconLeft } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useRef, useState } from "react"

import ArticleTOCPanel from "./ArticleTOC"
import ReaderActionBar from "./ReaderActionBar"
import {
  applyReaderRailOverflow,
  buildReaderBarItems,
  buildReaderRailItems,
  buildReaderSheetGroups,
} from "./ReaderActionItems.jsx"
import ReaderActionSheet from "./ReaderActionSheet"
import ReaderCoachMark from "./ReaderCoachMark"
import ReaderRail from "./ReaderRail"
import ReaderSavePillShape from "./ReaderSavePillShape"
import ReaderSpeechPlayer from "./ReaderSpeechPlayer"
import ReaderTextSheet from "./ReaderTextSheet"
import ReaderTopBar from "./ReaderTopBar.jsx"

import CustomTooltip from "@/components/ui/CustomTooltip"
import useArticleSpeech, { SPEECH_STATUS } from "@/hooks/useArticleSpeech"
import useDeskPosture from "@/hooks/useDeskPosture"
import useDesktopSidebar from "@/hooks/useDesktopSidebar"
import useElementWidth from "@/hooks/useElementWidth"
import useEntryActions from "@/hooks/useEntryActions"
import { polyglotState } from "@/hooks/useLanguage"
import useRailRoom from "@/hooks/useRailRoom"
import useReaderChromeVisibility from "@/hooks/useReaderChromeVisibility"
import useReaderCommands from "@/hooks/useReaderCommands"
import useReaderFullScreen from "@/hooks/useReaderFullScreen"
import useScreenWidth from "@/hooks/useScreenWidth"
import useSourceFullText from "@/hooks/useSourceFullText"
import useWindowClass from "@/hooks/useWindowClass"
import { canShareLinks, shareLink } from "@/platform/bridge"
import {
  articleHeadingsState,
  contentState,
  isOriginalContentLoadingState,
} from "@/store/contentState"
import { dataState } from "@/store/dataState"
import { accountHighlightsState } from "@/store/highlightsState"
import { offlineMarkShownState } from "@/store/offlineState"
import { markReaderCoachSeen, readerCoachSeenState } from "@/store/readerCoachState"
import { settingsState } from "@/store/settingsState"
import { isRightToLeftBrowsing } from "@/utils/content-browsing-direction"
import { getHighlightsOfEntry } from "@/utils/highlights"
import {
  fitReaderRail,
  fitWordedRail,
  getReaderBarRoom,
  isReaderBarLayout,
  resolveReaderRailOrder,
  shouldShowReaderCoach,
} from "@/utils/immersive-reader"
import { getOfflineMarkReserve } from "@/utils/offline-status"
import { shouldShowReaderActionBar } from "@/utils/reader-action-bar"
import { getSafeExternalUrl, openExternalUrl } from "@/utils/url"
import { wallhopExternalActionUrl } from "@/utils/wallhop-external"
import "./ActionButtons.css"

const ActionButtons = ({
  // The immersive reader swaps both bars for a floating Back button and the side rail.
  immersive = false,
  isPhotoSliderVisible = false,
  readerWidth = 0,
  optimizedReading = { available: false, enabled: false, onChange: () => {} },
  scrollContainerRef = null,
  // The summary sheet (the one hold-to-summarize opens); offered only while this article can be
  // summarized.
  summary = { available: false, onOpen: () => {} },
  // On-tap AI translation; only offered while AI is enabled for this session.
  translation = { available: false, active: false, onToggle: () => {} },
}) => {
  const { detailCloseButtonRef } = useDesktopSidebar()
  const { activeContent, isOriginalContentFetched } = useStore(contentState, {
    keys: ["activeContent", "isOriginalContentFetched"],
  })
  const isOriginalContentLoading = useStore(isOriginalContentLoadingState)
  const { hasIntegrations } = useStore(dataState, { keys: ["hasIntegrations"] })
  const { polyglot } = useStore(polyglotState)
  const headings = useStore(articleHeadingsState)
  const highlightCount = getHighlightsOfEntry(
    useStore(accountHighlightsState),
    activeContent,
  ).length

  const { contentBrowsingDirection, enableSwipeGesture } = useStore(settingsState, {
    keys: ["contentBrowsingDirection", "enableSwipeGesture"],
  })

  const wallhopExternalUrl = wallhopExternalActionUrl(activeContent?.url)
  const [dropdownVisible, setDropdownVisible] = useState(false)
  const [isTocVisible, setIsTocVisible] = useState(false)
  const [isTextSheetVisible, setIsTextSheetVisible] = useState(false)
  const [isMoreSheetVisible, setIsMoreSheetVisible] = useState(false)
  const tocMenuItemRef = useRef(null)
  const moreButtonRef = useRef(null)
  const actionButtonsRef = useRef(null)
  const coachSeen = useStore(readerCoachSeenState)
  const isCoachVisible = shouldShowReaderCoach({ immersive, seen: coachSeen })

  const isForcedVisible =
    dropdownVisible ||
    isTocVisible ||
    isTextSheetVisible ||
    isMoreSheetVisible ||
    isPhotoSliderVisible ||
    isCoachVisible

  const { isVisible, visibilityState } = useReaderChromeVisibility({
    actionButtonsRef,
    articleId: activeContent?.id,
    immersive,
    isForcedVisible,
    scrollContainerRef,
  })

  const hasHeadings = headings.length > 0
  const speech = useArticleSpeech({
    articleId: activeContent?.id,
    content: activeContent?.content,
    scrollRef: scrollContainerRef,
    title: activeContent?.title,
  })
  const isSpeechActive = speech.status !== SPEECH_STATUS.IDLE

  const {
    handleCopyLink,
    handleFetchContent,
    handleSaveToThirdPartyServices,
    handleToggleStarred,
    handleToggleStatus,
    handleOpenLinkExternally,
  } = useEntryActions()

  const {
    canNavigateNext,
    canNavigatePrevious,
    exitDetailView,
    isResolving,
    navigateToNextArticle,
    navigateToPreviousArticle,
  } = useReaderCommands()

  const fullScreen = useReaderFullScreen()
  const { isBelowMedium } = useScreenWidth()
  const { windowClass } = useWindowClass()
  const showActionBar = shouldShowReaderActionBar(windowClass)

  const sourceFullText = useSourceFullText(activeContent.feed?.id)
  const handleToggleSourceFullText = async () => {
    const turnOn = !sourceFullText.enabled
    const storyId = activeContent.id
    const saved = await sourceFullText.setEnabled(turnOn)
    // Turning it on brings the story on screen in full too, as "Get full text" does. By then the
    // reader may be on another story, of a source that was not asked about: that one stays as it is.
    if (saved && turnOn && contentState.get().activeContent?.id === storyId) {
      void handleFetchContent()
    }
  }
  const fullTextItem = { ...sourceFullText, onToggle: handleToggleSourceFullText }

  const isUnread = activeContent.status === "unread"
  const isStarred = activeContent.starred
  const isBrowsingRightToLeft = isRightToLeftBrowsing(contentBrowsingDirection)
  const actionLabels = {
    articleActions: polyglot.t("reader_chrome.article_actions"),
    back: polyglot.t("article_card.back_to_list_tooltip"),
    fetch: polyglot.t("article_card.fetch_original_tooltip"),
    fullText: polyglot.t("reader_chrome.full_text_always"),
    fullTextState: polyglot.t(
      sourceFullText.enabled
        ? "reader_chrome.full_text_state_on"
        : "reader_chrome.full_text_state_off",
    ),
    more: polyglot.t("article_card.more_actions_tooltip"),
    next: polyglot.t("article_card.next_tooltip"),
    previous: polyglot.t("article_card.previous_tooltip"),
    star: isStarred
      ? polyglot.t("article_card.unstar_tooltip")
      : polyglot.t("article_card.star_tooltip"),
    summarize: polyglot.t("reader_chrome.summarize"),
    status: isUnread
      ? polyglot.t("article_card.mark_as_read_tooltip")
      : polyglot.t("article_card.mark_as_unread_tooltip"),
    text: polyglot.t("reader_chrome.text_options"),
    translate: translation.active
      ? polyglot.t("ai_tasks.show_original")
      : polyglot.t("ai_tasks.translate"),
  }

  const listenLabel = isSpeechActive
    ? polyglot.t("reader_chrome.listen_stop")
    : polyglot.t("reader_chrome.listen")
  const handleListen = isSpeechActive ? speech.stop : speech.start

  const isOriginalContentFetchDisabled = isOriginalContentFetched || isOriginalContentLoading

  const handleFetchOriginalContent = () => {
    void handleFetchContent()
  }

  const canShare = canShareLinks()
  const handleShare = async () => {
    try {
      await shareLink({ title: activeContent.title, url: activeContent.url })
    } catch (error) {
      console.error("Error sharing article:", error)
    }
  }

  // Feed-supplied URL: only http(s), opened without an opener reference.
  const commentsUrl = getSafeExternalUrl(activeContent.comments_url)
  const handleViewComments = () => openExternalUrl(commentsUrl)

  const handleOpenViaWallhop = () => {
    if (
      wallhopExternalUrl &&
      globalThis.confirm(polyglot.t("article_card.wallhop_external_consent"))
    ) {
      globalThis.open(wallhopExternalUrl, "_blank", "noopener,noreferrer")
    }
  }

  const handleMoreSheetClose = () => {
    setIsMoreSheetVisible(false)
    setIsTocVisible(false)
  }

  // Tier 1: Back, Previous, Next, Star, Summarize (when available), Text, More.
  const textAction = {
    expanded: isTextSheetVisible,
    icon: <span aria-hidden="true">Aa</span>,
    key: "text",
    label: polyglot.t("reader.rail.text"),
    onClick: () => setIsTextSheetVisible(true),
    popup: "dialog",
    triggerAttr: { "data-reader-text-trigger": true },
  }

  const readerItemsContext = {
    actionLabels,
    activeContent,
    canNavigateNext,
    canNavigatePrevious,
    canShare,
    commentsUrl,
    exitDetailView,
    handleCopyLink,
    handleFetchOriginalContent,
    handleListen,
    handleOpenLinkExternally,
    handleOpenViaWallhop,
    handleSaveToThirdPartyServices,
    handleShare,
    handleToggleStarred,
    handleToggleStatus,
    handleViewComments,
    hasHeadings,
    hasIntegrations,
    highlightCount,
    immersive,
    isBrowsingRightToLeft,
    isMoreSheetVisible,
    isOriginalContentFetchDisabled,
    isOriginalContentLoading,
    isResolving,
    isStarred,
    isUnread,
    listenLabel,
    navigateToNextArticle,
    navigateToPreviousArticle,
    polyglot,
    setIsMoreSheetVisible,
    setIsTocVisible,
    sourceFullText: fullTextItem,
    speech,
    summary,
    textAction,
    translation,
    wallhopExternalUrl,
  }
  const barItems = buildReaderBarItems(readerItemsContext)
  const sheetGroups = buildReaderSheetGroups(readerItemsContext)
  const railItemsByKey = buildReaderRailItems(readerItemsContext)
  const { fold, height, width } = useDeskPosture()
  // Until the reader is measured, the window stands in for it (they are the same on a phone).
  const barWidth = readerWidth || width
  const isBarLayout =
    immersive && !fold && isReaderBarLayout({ readerWidth: barWidth, windowHeight: height })
  // The labelled Save pill of the bar, measured: its width depends on the language and the font.
  const [pillShapeRef, pillWidth] = useElementWidth()
  const isOfflineMark = useStore(offlineMarkShownState)
  const markReserve = (gap) => (isOfflineMark ? getOfflineMarkReserve(gap) : 0)
  const barReserve = markReserve(2)
  const iconRailReserve = markReserve(fold || height <= 480 ? 2 : 10)
  const wordedRailReserve = markReserve(8)
  const pillLabels = {
    saved: polyglot.t("reader_chrome.later_saved"),
    unsaved: polyglot.t("reader_chrome.later"),
  }
  const railOrder = resolveReaderRailOrder({
    bar: isBarLayout,
    canShare,
    canSummarize: summary.available,
  })
  // The side rail's words: between the safe areas, above its own margin and under Full screen, or
  // in the segment below a horizontal hinge. Keep the margins in step with ReaderRail.css.
  const [railRef, railRoom, railFoot] = useRailRoom()
  const railMargins =
    (height <= 480 ? 6 : 16 + (fullScreen.isOffered ? 68 : 12)) + wordedRailReserve
  const words = isBarLayout
    ? null
    : fitWordedRail(
        railOrder,
        fold ? fold.bottomHeight - 6 - railFoot - wordedRailReserve : railRoom - railMargins,
      )
  const { visible, overflow, pill } = words
    ? { ...words, pill: false }
    : fitReaderRail(
        railOrder,
        isBarLayout
          ? getReaderBarRoom(barWidth) - barReserve
          : (fold?.bottomHeight ?? height) - iconRailReserve,
        { bar: isBarLayout, pillWidth },
      )
  applyReaderRailOverflow({ actionLabels, immersive, overflow, railItemsByKey, sheetGroups })
  const sheets = (
    <>
      <ReaderActionSheet
        closeLabel={polyglot.t("reader_chrome.close")}
        groups={sheetGroups}
        label={actionLabels.articleActions}
        title={polyglot.t("reader_chrome.more")}
        visible={isMoreSheetVisible && !isTocVisible}
        onClose={handleMoreSheetClose}
      />
      <ReaderActionSheet
        closeLabel={polyglot.t("reader_chrome.close")}
        groups={[]}
        label={polyglot.t("article_toc.tooltip")}
        title={polyglot.t("article_toc.tooltip")}
        visible={isMoreSheetVisible && isTocVisible}
        onClose={handleMoreSheetClose}
      >
        <ArticleTOCPanel onBack={() => setIsTocVisible(false)} onClose={handleMoreSheetClose} />
      </ReaderActionSheet>
    </>
  )

  const speechPlayer = isSpeechActive && (
    <ReaderSpeechPlayer
      aboveBar={isVisible && (immersive ? isBarLayout : showActionBar)}
      paused={speech.status === SPEECH_STATUS.PAUSED}
      labels={{
        next: polyglot.t("reader_chrome.listen_next"),
        pause: polyglot.t("reader_chrome.listen_pause"),
        player: polyglot.t("reader_chrome.listen_player"),
        previous: polyglot.t("reader_chrome.listen_previous"),
        resume: polyglot.t("reader_chrome.listen_resume"),
        stop: polyglot.t("reader_chrome.listen_stop"),
      }}
      position={polyglot.t("reader_chrome.listen_position", {
        current: speech.block + 1,
        total: speech.blockCount,
      })}
      onNext={() => speech.skip(1)}
      onPrevious={() => speech.skip(-1)}
      onStop={speech.stop}
      onTogglePause={speech.togglePause}
    />
  )

  if (immersive) {
    const railItems = visible.map((key) =>
      pill && key === "star"
        ? {
            ...railItemsByKey.star,
            text: isStarred ? pillLabels.saved : pillLabels.unsaved,
            otherText: isStarred ? pillLabels.unsaved : pillLabels.saved,
          }
        : railItemsByKey[key],
    )
    const coachLabel = (key) => {
      if (key === "text") {
        return textAction.label
      }
      // Opening a story usually marks it read, so the button then offers the opposite.
      if (key === "status" && !isUnread) {
        return polyglot.t("reader_chrome.coach_status_read")
      }
      return polyglot.t(`reader_chrome.coach_${key}`)
    }
    const coachItems = railItems.map(({ icon, key, tone }) => ({
      icon,
      key,
      // Short names under the enlarged buttons; the rail itself keeps the full ones.
      label: coachLabel(key),
      tone,
    }))

    // As in the classic reader, Back only hides with the controls on compact windows and above the
    // bottom bar; elsewhere it stays pinned in its corner (the text column leaves room for it).
    const chromeClassName = [
      "imm-chrome",
      isBarLayout ? "imm-chrome--bar" : "",
      showActionBar || isBarLayout ? "" : "imm-chrome--pinned-back",
      isVisible ? "" : "imm-chrome--hidden",
    ]
      .filter(Boolean)
      .join(" ")

    return (
      <>
        <div
          ref={actionButtonsRef}
          className={chromeClassName}
          data-chrome-state={visibilityState}
          data-testid="immersive-chrome"
        >
          <CustomTooltip mini content={actionLabels.back} position="right">
            <button
              ref={detailCloseButtonRef}
              aria-label={actionLabels.back}
              className="imm-chrome__back nf-round-glass"
              data-action="back"
              type="button"
              onClick={() => exitDetailView()}
            >
              <IconLeft aria-hidden="true" />
            </button>
          </CustomTooltip>
          {fullScreen.isOffered && (
            <CustomTooltip mini content={fullScreen.label} position="left">
              <button
                aria-label={fullScreen.label}
                className="imm-chrome__full-screen nf-round-glass"
                data-action="full-screen"
                type="button"
                onClick={fullScreen.onToggle}
              >
                {fullScreen.isFullScreen ? (
                  <IconFullscreenExit aria-hidden="true" />
                ) : (
                  <IconFullscreen aria-hidden="true" />
                )}
              </button>
            </CustomTooltip>
          )}
          {/* First, so the bar paints over it. */}
          {isBarLayout && <div aria-hidden="true" className="reader-bar-fade" />}
          {isBarLayout && <ReaderSavePillShape ref={pillShapeRef} labels={pillLabels} />}
          <ReaderRail
            ref={railRef}
            isBarLayout={isBarLayout}
            isVisible={isVisible}
            items={railItems}
            label={actionLabels.articleActions}
            tooltipPosition={isBarLayout ? "top" : isBrowsingRightToLeft ? "right" : "left"}
            visibilityState={visibilityState}
            words={words}
          />
        </div>
        {sheets}
        {speechPlayer}
        <ReaderTextSheet
          optimizedReading={optimizedReading}
          visible={isTextSheetVisible}
          onClose={() => setIsTextSheetVisible(false)}
        />
        <ReaderCoachMark
          items={coachItems}
          visible={isCoachVisible}
          labels={{
            body: polyglot.t("reader_chrome.coach_body"),
            buttons: polyglot.t("reader_chrome.coach_buttons"),
            skip: polyglot.t("reader_chrome.coach_skip"),
            title: polyglot.t("reader_chrome.coach_title"),
          }}
          onClose={markReaderCoachSeen}
        />
      </>
    )
  }

  return (
    <>
      <ReaderTopBar
        actionButtonsRef={actionButtonsRef}
        actionLabels={actionLabels}
        activeContent={activeContent}
        canNavigateNext={canNavigateNext}
        canNavigatePrevious={canNavigatePrevious}
        canShare={canShare}
        commentsUrl={commentsUrl}
        detailCloseButtonRef={detailCloseButtonRef}
        dropdownVisible={dropdownVisible}
        enableSwipeGesture={enableSwipeGesture}
        exitDetailView={exitDetailView}
        fullScreen={fullScreen}
        handleCopyLink={handleCopyLink}
        handleFetchOriginalContent={handleFetchOriginalContent}
        handleListen={handleListen}
        handleOpenLinkExternally={handleOpenLinkExternally}
        handleOpenViaWallhop={handleOpenViaWallhop}
        handleSaveToThirdPartyServices={handleSaveToThirdPartyServices}
        handleShare={handleShare}
        handleToggleStarred={handleToggleStarred}
        handleToggleStatus={handleToggleStatus}
        handleViewComments={handleViewComments}
        hasHeadings={hasHeadings}
        hasIntegrations={hasIntegrations}
        highlightCount={highlightCount}
        isBelowMedium={isBelowMedium}
        isBrowsingRightToLeft={isBrowsingRightToLeft}
        isOriginalContentFetchDisabled={isOriginalContentFetchDisabled}
        isOriginalContentLoading={isOriginalContentLoading}
        isResolving={isResolving}
        isStarred={isStarred}
        isTextSheetVisible={isTextSheetVisible}
        isTocVisible={isTocVisible}
        isUnread={isUnread}
        isVisible={isVisible}
        listenLabel={listenLabel}
        moreButtonRef={moreButtonRef}
        navigateToNextArticle={navigateToNextArticle}
        navigateToPreviousArticle={navigateToPreviousArticle}
        polyglot={polyglot}
        setDropdownVisible={setDropdownVisible}
        setIsTextSheetVisible={setIsTextSheetVisible}
        setIsTocVisible={setIsTocVisible}
        showActionBar={showActionBar}
        sourceFullText={fullTextItem}
        speech={speech}
        summary={summary}
        tocMenuItemRef={tocMenuItemRef}
        translation={translation}
        visibilityState={visibilityState}
        wallhopExternalUrl={wallhopExternalUrl}
        windowClass={windowClass}
      />
      {showActionBar && (
        <ReaderActionBar
          isVisible={isVisible}
          items={barItems}
          label={actionLabels.articleActions}
          visibilityState={visibilityState}
        />
      )}
      {/* An open sheet survives a fold/unfold resize across window classes. */}
      {(showActionBar || isMoreSheetVisible) && sheets}
      {speechPlayer}
      <ReaderTextSheet
        optimizedReading={optimizedReading}
        visible={isTextSheetVisible}
        onClose={() => setIsTextSheetVisible(false)}
      />
    </>
  )
}

export default ActionButtons

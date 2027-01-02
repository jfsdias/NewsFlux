import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { domToReact } from "html-react-parser"
import { littlefoot } from "littlefoot"
import {
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { useLocation, useNavigate, useParams } from "react-router"

import ActionButtons from "./ActionButtons"
import ArticleEnclosures from "./ArticleEnclosures"
import ArticleEnd from "./ArticleEnd"
import getHtmlParserOptions from "./ArticleHtmlOptions.jsx"
import {
  ArticleTranslationBanner,
  ArticleTranslationBody,
  ArticleTranslationPending,
} from "./ArticleTranslation"
import EnclosurePlayer from "./EnclosurePlayer"
import ImmersiveHero from "./ImmersiveHero"
import ReaderArticleHeader from "./ReaderArticleHeader.jsx"
import ReaderEdges from "./ReaderEdges"
import ReadingProgress from "./ReadingProgress"

import HoldRipple from "@/components/MorningEdition/HoldRipple"
import AdaptiveScrollArea from "@/components/ui/AdaptiveScrollArea"
import ContentErrorBoundary from "@/components/ui/ContentErrorBoundary"
import FadeTransition from "@/components/ui/FadeTransition"
import useArticleSummary from "@/hooks/useArticleSummary"
import useArticleTranslation from "@/hooks/useArticleTranslation"
import { updateEntriesStatusOptimistically } from "@/hooks/useEntryActions"
import useKeptUnread from "@/hooks/useKeptUnread"
import { polyglotState } from "@/hooks/useLanguage"
import usePullToNext from "@/hooks/usePullToNext"
import useReaderCommands from "@/hooks/useReaderCommands"
import useReaderContinuity from "@/hooks/useReaderContinuity"
import useReaderFragments from "@/hooks/useReaderFragments"
import useReaderPhotoSlider from "@/hooks/useReaderPhotoSlider"
import useReaderResizeAnchor from "@/hooks/useReaderResizeAnchor"
import useReaderSummarySheet from "@/hooks/useReaderSummarySheet"
import useReaderTint from "@/hooks/useReaderTint"
import useReaderWidth from "@/hooks/useReaderWidth"
import useReadingSignalReader from "@/hooks/useReadingSignalReader"
import useScreenWidth, {
  hasCoarsePointerState,
  prefersReducedMotionState,
  prefersReducedTransparencyState,
} from "@/hooks/useScreenWidth"
import { activeContentState, contentState } from "@/store/contentState"
import { catalogFeedsByIdState, dataState } from "@/store/dataState"
import { homeIdentityState } from "@/store/homePageState"
import { articleDetailSettingsState } from "@/store/settingsState"
import getExplicitArticleDoi from "@/utils/article-doi"
import { parseSanitizedArticleHtml } from "@/utils/article-html-sanitizer"
import formatCategoryDisplayName from "@/utils/category-display-name"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import { getReaderBarClearance, scrollReaderToTarget } from "@/utils/hold-reading-line"
import { getHomeIdentityKey } from "@/utils/home-page"
import buildArticleImageModel from "@/utils/images"
import { resolveWideScreenMode } from "@/utils/immersive-reader"
import { getFontTracking } from "@/utils/settings-options"
import { getReaderSourceIdentity } from "@/utils/source-identity"
import { getSafeExternalUrl } from "@/utils/url"
import "./ArticleDetail.css"
import "./ImmersiveReader.css"
import "./ReaderStyles.css"
import "./littlefoot.css"

const ArticleLightbox = lazy(() => import("./ArticleLightbox"))
const ReaderHighlights = lazy(() => import("@/components/Highlights/ReaderHighlights"))
const SummarySheet = lazy(() => import("@/components/MorningEdition/SummarySheet"))
const EMPTY_ATTACHMENTS = { items: [], primaryMedia: null }

const ArticleDetail = forwardRef((_, ref) => {
  // Not compiled before the split either: measured, and not worth its size (roadmap, 2026-12-23).
  "use no memo"

  const navigate = useNavigate()
  const location = useLocation()
  const { entryId: routeEntryId } = useParams()
  const { isBelowMedium } = useScreenWidth()
  const prefersReducedMotion = useStore(prefersReducedMotionState)
  const { polyglot } = useStore(polyglotState)

  const articleTitleId = useId()
  const activeContent = useStore(activeContentState)
  const { currentUser, sessionRevision } = useStore(dataState, {
    keys: ["currentUser", "sessionRevision"],
  })
  const summaryUserId = activeContent.user_id ?? currentUser?.id ?? null
  const scrollContainerRef = useRef(null)
  const articleSummary = useArticleSummary({
    activeContent,
    routeEntryId,
    sessionRevision,
  })
  const articleTranslation = useArticleTranslation({
    activeContent,
    routeEntryId,
    sessionRevision,
  })
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  const resolvedFeed = catalogFeedsById.get(String(activeContent.feed.id)) ?? activeContent.feed
  const readerSourceIdentity = getReaderSourceIdentity(resolvedFeed)
  const sourceFeedId = resolvedFeed?.id
  const sourceFeedNumber = Number(sourceFeedId)
  const sourceFeedPath =
    Number.isSafeInteger(sourceFeedNumber) && sourceFeedNumber > 0
      ? `/feed/${sourceFeedNumber}`
      : null
  const displayTitle = getEntryDisplayTitle(
    activeContent.title,
    polyglot.t("article_card.untitled_article"),
  )
  const activeContentHtml = activeContent.content ?? ""
  const deferredContentHtml = useDeferredValue(activeContentHtml, "")
  const isArticleBodyPending = deferredContentHtml !== activeContentHtml
  const continuityIdentity = useStore(homeIdentityState)
  const hasCoarsePointer = useStore(hasCoarsePointerState)
  const noteReaderJump = useReaderContinuity({
    identityKey: getHomeIdentityKey(continuityIdentity),
    entryId: activeContent.id,
    content: activeContentHtml,
    pending: isArticleBodyPending,
    restore: !location.state?.highlightId,
    scrollRef: scrollContainerRef,
    scrollMode: isBelowMedium || hasCoarsePointer,
    sessionRevision,
  })
  useReadingSignalReader({
    entry: activeContent,
    scrollRef: scrollContainerRef,
    pending: isArticleBodyPending,
  })
  const renderableContentHtml = isArticleBodyPending ? "" : deferredContentHtml
  const {
    articleWidth,
    contentBrowsingDirection,
    edgeToEdgeImages,
    fontFamily,
    fontSize,
    immersiveReader,
    lightboxSlideAnimation,
    markReadBy,
    readerLineHeight,
    readerWideMode,
    showFeedIcon,
    titleAlignment,
  } = useStore(articleDetailSettingsState)
  useReaderResizeAnchor({
    entryId: activeContent.id,
    scrollMode: isBelowMedium || hasCoarsePointer,
    scrollRef: scrollContainerRef,
    textLayout: [articleWidth, fontFamily, fontSize, readerLineHeight].join("|"),
  })
  const immersive = immersiveReader
  const readerTint = useReaderTint(activeContent, { enabled: immersive })
  const articleRef = useRef(null)
  const followFragment = useReaderFragments({
    articleRef,
    pending: isArticleBodyPending,
    scrollRef: scrollContainerRef,
  })
  const setArticleRef = useCallback(
    (node) => {
      articleRef.current = node
      if (typeof ref === "function") {
        ref(node)
      } else if (ref) {
        ref.current = node
      }
    },
    [ref],
  )
  const readerWidth = useReaderWidth(articleRef, { enabled: immersive })
  const reducedTransparency = useStore(prefersReducedTransparencyState)
  const { canNavigateNext, navigateToNextArticle } = useReaderCommands()
  const pull = usePullToNext({
    articleId: activeContent.id,
    canNavigate: canNavigateNext,
    enabled: immersive,
    onNavigate: navigateToNextArticle,
    scrollRef: scrollContainerRef,
  })
  const readPresentationRef = useRef({ handled: false, key: null })
  const [enclosuresOpenState, setEnclosuresOpenState] = useState({ articleId: null, open: false })
  const [optimizedReadingKey, setOptimizedReadingKey] = useState(null)
  const visitKey = location.state?.readerVisitKey ?? location.key
  const optimizedReadingScope = `${sessionRevision}:${visitKey}:${activeContent.id}`
  const canOptimizeReading = !isArticleBodyPending && Boolean(renderableContentHtml)
  const optimizedReading = canOptimizeReading && optimizedReadingKey === optimizedReadingScope
  const { isKeptUnread, noteFailedMark } = useKeptUnread({
    entry: activeContent,
    visitKey: `${visitKey}:${routeEntryId}`,
  })

  useEffect(() => {
    if (!routeEntryId) {
      readPresentationRef.current = { handled: false, key: null }
      return
    }

    const numericRouteEntryId = Number(routeEntryId)
    const presentationKey = `${sessionRevision}:${location.pathname}:${routeEntryId}`
    if (readPresentationRef.current.key !== presentationKey) {
      readPresentationRef.current = { handled: false, key: presentationKey }
    }

    let frameId = null
    const scheduleReadCheck = () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
      frameId = requestAnimationFrame(() => {
        frameId = null
        if (
          document.visibilityState !== "visible" ||
          readPresentationRef.current.key !== presentationKey ||
          readPresentationRef.current.handled ||
          !Number.isSafeInteger(numericRouteEntryId) ||
          numericRouteEntryId <= 0
        ) {
          return
        }

        const currentSessionRevision = dataState.get().sessionRevision
        const currentActiveContent = contentState.get().activeContent
        if (
          currentSessionRevision !== sessionRevision ||
          currentActiveContent?.id !== numericRouteEntryId ||
          activeContent.id !== numericRouteEntryId
        ) {
          return
        }

        readPresentationRef.current.handled = true
        if (markReadBy === "view" && currentActiveContent.status === "unread" && !isKeptUnread()) {
          updateEntriesStatusOptimistically([currentActiveContent], "read", () => {
            noteFailedMark()
            Message.error(polyglot.t("content.mark_as_read_error"))
          })
        }
      })
    }

    scheduleReadCheck()
    document.addEventListener("visibilitychange", scheduleReadCheck)
    return () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
      document.removeEventListener("visibilitychange", scheduleReadCheck)
    }
  }, [
    activeContent,
    isKeptUnread,
    location.pathname,
    markReadBy,
    noteFailedMark,
    polyglot,
    routeEntryId,
    sessionRevision,
  ])

  const {
    completePhotoSliderClose,
    handlePhotoSliderExited,
    handlePhotoSliderExiting,
    handlePhotoSliderView,
    hasOpenedPhotoSlider,
    isPhotoSliderCloseRequested,
    isPhotoSliderVisible,
    selectedIndex,
    togglePhotoSlider,
  } = useReaderPhotoSlider({
    articleId: activeContent.id,
    getVisibleAttachments: () => visibleAttachments,
    scrollContainerRef,
    setEnclosuresOpenState,
  })

  const {
    canOpenSummary,
    closeHoldSummary,
    hold,
    holdSummaryEntry,
    isSummarySheetLoaded,
    saveHoldSummaryForLater,
    tapSummarize,
  } = useReaderSummarySheet({
    activeContent,
    articleSummary,
    isArticleBodyPending,
    isPhotoSliderVisible,
    scrollContainerRef,
  })

  const jumpStateRef = useRef({
    pendingFocusTarget: /** @type {HTMLElement | null} */ (null),
    target: /** @type {HTMLElement | null} */ (null),
    timer: /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined),
  })
  useEffect(() => {
    const jumpState = jumpStateRef.current
    return () => {
      clearTimeout(jumpState.timer)
      if (jumpState.target) {
        delete jumpState.target.dataset.summaryTarget
      }
      jumpState.target = null
      jumpState.pendingFocusTarget = null
    }
  }, [activeContent.id])

  const getArticleBody = useCallback(
    () => scrollContainerRef.current?.getScrollElement()?.querySelector(".article-body") ?? null,
    [],
  )

  const handleJumpToParagraph = useCallback(
    (paragraphElement) => {
      const scroller = scrollContainerRef.current?.getScrollElement()
      if (!scroller || !paragraphElement || !paragraphElement.isConnected) {
        return
      }
      const jumpState = jumpStateRef.current
      clearTimeout(jumpState.timer)
      if (jumpState.target && jumpState.target !== paragraphElement) {
        delete jumpState.target.dataset.summaryTarget
      }
      paragraphElement.tabIndex = -1
      delete paragraphElement.dataset.summaryTarget
      void paragraphElement.offsetWidth
      paragraphElement.dataset.summaryTarget = "true"
      jumpState.target = paragraphElement
      jumpState.pendingFocusTarget = paragraphElement
      jumpState.timer = setTimeout(() => {
        delete paragraphElement.dataset.summaryTarget
        if (jumpStateRef.current.target === paragraphElement) {
          jumpStateRef.current.target = null
        }
      }, 2000)

      noteReaderJump()
      scroller.dispatchEvent(new CustomEvent("nf-reader-jump"))
      const clearance = getReaderBarClearance(articleRef.current, scroller)
      scrollReaderToTarget(scroller, paragraphElement, {
        gap: Math.max(scroller.clientHeight * 0.25, clearance),
        reducedMotion: prefersReducedMotion,
      })
      closeHoldSummary()
    },
    [closeHoldSummary, noteReaderJump, prefersReducedMotion],
  )

  const handleAfterSummaryClose = useCallback(() => {
    const target = jumpStateRef.current.pendingFocusTarget
    jumpStateRef.current.pendingFocusTarget = null
    if (target?.isConnected) {
      target.focus({ preventScroll: true })
    }
  }, [])
  const lightboxAnimationConfig = useMemo(() => {
    if (prefersReducedMotion) {
      return { fade: 0, navigation: 0 }
    }
    return lightboxSlideAnimation ? { fade: 250 } : { fade: 250, navigation: 0 }
  }, [lightboxSlideAnimation, prefersReducedMotion])

  const attachments = activeContent.attachments ?? EMPTY_ATTACHMENTS
  const { items: attachmentItems, primaryMedia } = attachments
  const { getImageIndex, imageSlides, visibleAttachments } = useMemo(
    () => buildArticleImageModel(renderableContentHtml, attachmentItems),
    [attachmentItems, renderableContentHtml],
  )
  const enclosuresOpen =
    enclosuresOpenState.articleId === activeContent.id && enclosuresOpenState.open
  const heroSource = immersive ? (activeContent.coverSource ?? null) : null
  const htmlParserOptions = useMemo(
    () => getHtmlParserOptions(getImageIndex, togglePhotoSlider, heroSource),
    [getImageIndex, heroSource, togglePhotoSlider],
  )
  const parsedHtml = useMemo(
    // Feed HTML is untrusted: render only the allowlisted tree (iframes are sandboxed video embeds).
    () => domToReact(parseSanitizedArticleHtml(renderableContentHtml), htmlParserOptions),
    [htmlParserOptions, renderableContentHtml],
  )

  // While translated, the translated text replaces the body; the original returns with one tap.
  const translatedNodes =
    articleTranslation.active && articleTranslation.view.nodes.length > 0
      ? articleTranslation.view.nodes
      : null

  const handleEnclosuresOpenChange = (open) => {
    setEnclosuresOpenState({ articleId: activeContent.id, open })
  }

  const categoryId = activeContent.feed.category?.id
  const categoryTitle = formatCategoryDisplayName(activeContent.feed.category)

  const { coverSource } = activeContent
  const sourceUrl = getSafeExternalUrl(activeContent.url)
  const articleDoi = getExplicitArticleDoi(activeContent.url)

  // The immersive column is laid out by CSS (measure and rail gutter); classic keeps its inline width.
  const responsiveMaxWidth = immersive ? undefined : isBelowMedium ? "90%" : `${articleWidth}ch`
  const wideMode = immersive
    ? resolveWideScreenMode({
        hasImage: Boolean(coverSource),
        mode: readerWideMode,
        readerWidth,
        reducedTransparency,
      })
    : undefined

  // pretty footnotes
  useEffect(() => {
    if (isArticleBodyPending) {
      return
    }

    const lf = littlefoot()
    return () => {
      lf.unmount()
    }
  }, [activeContent.id, isArticleBodyPending])

  // Focus the scrollable area when activeContent changes
  useEffect(() => {
    if (scrollContainerRef.current) {
      const scrollElement = scrollContainerRef.current.getScrollElement()
      scrollElement?.focus()
    }
  }, [activeContent.id])

  const articleHeader = (
    <ReaderArticleHeader
      activeContent={activeContent}
      articleDoi={articleDoi}
      articleTitleId={articleTitleId}
      categoryId={categoryId}
      categoryTitle={categoryTitle}
      displayTitle={displayTitle}
      fontFamily={fontFamily}
      immersive={immersive}
      readerSourceIdentity={readerSourceIdentity}
      resolvedFeed={resolvedFeed}
      responsiveMaxWidth={responsiveMaxWidth}
      showFeedIcon={showFeedIcon}
      sourceFeedPath={sourceFeedPath}
      sourceUrl={sourceUrl}
      titleAlignment={titleAlignment}
    />
  )

  const actionButtons = (
    <ActionButtons
      immersive={immersive}
      isPhotoSliderVisible={isPhotoSliderVisible}
      readerWidth={readerWidth}
      scrollContainerRef={scrollContainerRef}
      optimizedReading={{
        available: canOptimizeReading,
        enabled: optimizedReading,
        onChange: (enabled) => setOptimizedReadingKey(enabled ? optimizedReadingScope : null),
      }}
      summary={{
        available: canOpenSummary && !isArticleBodyPending,
        onOpen: tapSummarize,
      }}
      translation={{
        available: articleTranslation.canTranslate && !isArticleBodyPending,
        active: articleTranslation.active,
        onToggle: articleTranslation.active
          ? articleTranslation.showOriginal
          : articleTranslation.translate,
      }}
    />
  )

  return (
    <article
      ref={setArticleRef}
      aria-labelledby={articleTitleId}
      className={`article-content ${edgeToEdgeImages ? "edge-to-edge" : ""} ${immersive ? "article-content--immersive" : ""}`.trim()}
      data-reader-presentation={immersive ? "immersive" : "classic"}
      data-tint-source={immersive ? (readerTint.source ?? undefined) : undefined}
      data-title-align={immersive ? "left" : titleAlignment}
      data-wide-mode={wideMode}
      tabIndex={-1}
      style={{
        "--article-width": articleWidth,
        "--reader-fs": `${fontSize}rem`,
        "--reader-family": fontFamily,
        "--reader-tracking": getFontTracking(fontFamily),
        ...(immersive ? readerTint.style : null),
      }}
    >
      <ReadingProgress
        articleId={activeContent.id}
        pending={isArticleBodyPending}
        scrollRef={scrollContainerRef}
      />
      <ReaderEdges articleId={activeContent.id} scrollRef={scrollContainerRef} />
      {wideMode === "blurred" && coverSource && (
        <div aria-hidden="true" className="imm-backdrop" data-testid="immersive-backdrop">
          <img alt="" className="imm-backdrop__image" decoding="async" src={coverSource} />
        </div>
      )}
      {immersive && actionButtons}
      <AdaptiveScrollArea
        ref={scrollContainerRef}
        className="scroll-container"
        scrollableNodeProps={{ tabIndex: -1 }}
      >
        {!immersive && actionButtons}
        <FadeTransition className={immersive ? "imm-stage" : undefined}>
          {immersive ? (
            <ImmersiveHero alt={displayTitle} src={coverSource} storyId={activeContent.id}>
              {articleHeader}
            </ImmersiveHero>
          ) : (
            articleHeader
          )}
          {articleTranslation.active && !isArticleBodyPending && (
            <ArticleTranslationBanner
              polyglot={polyglot}
              style={{ maxWidth: responsiveMaxWidth }}
              translation={articleTranslation}
            />
          )}
          <div
            key={activeContent.id}
            aria-busy={isArticleBodyPending || undefined}
            className="article-body"
            data-optimized-reading={optimizedReading || undefined}
            style={{
              fontSize: `${fontSize}rem`,
              maxWidth: responsiveMaxWidth,
              fontFamily: fontFamily,
            }}
            onClick={followFragment}
          >
            {isArticleBodyPending ? (
              <div className="article-body-loading" />
            ) : (
              <>
                {primaryMedia && (
                  <EnclosurePlayer
                    key={primaryMedia.id ?? primaryMedia.url}
                    enclosure={primaryMedia}
                    poster={coverSource}
                  />
                )}
                <ContentErrorBoundary
                  label="article body"
                  originalUrl={sourceUrl}
                  resetKey={activeContent.id}
                >
                  {translatedNodes ? (
                    <>
                      <ArticleTranslationBody nodes={translatedNodes} />
                      {!articleTranslation.view.complete && (
                        <ArticleTranslationPending
                          polyglot={polyglot}
                          translation={articleTranslation}
                        />
                      )}
                    </>
                  ) : (
                    parsedHtml
                  )}
                </ContentErrorBoundary>
                <ArticleEnclosures
                  items={visibleAttachments}
                  open={enclosuresOpen}
                  onImagePreview={togglePhotoSlider}
                  onOpenChange={handleEnclosuresOpenChange}
                />
                {hasOpenedPhotoSlider && (
                  <ContentErrorBoundary label="image lightbox" resetKey={activeContent.id}>
                    <Suspense fallback={null}>
                      <ArticleLightbox
                        animation={lightboxAnimationConfig}
                        closeRequested={isPhotoSliderCloseRequested}
                        direction={contentBrowsingDirection}
                        index={selectedIndex}
                        open={isPhotoSliderVisible}
                        slides={imageSlides}
                        onClose={completePhotoSliderClose}
                        onExited={handlePhotoSliderExited}
                        onExiting={handlePhotoSliderExiting}
                        onView={handlePhotoSliderView}
                      />
                    </Suspense>
                  </ContentErrorBoundary>
                )}
              </>
            )}
          </div>
          {!isArticleBodyPending && (
            <ArticleEnd
              entry={activeContent}
              pull={immersive ? pull : null}
              sourceName={readerSourceIdentity.displayName}
              sourceUrl={sourceUrl}
              style={{ maxWidth: responsiveMaxWidth }}
              variant={immersive ? "immersive" : "classic"}
            />
          )}
        </FadeTransition>
      </AdaptiveScrollArea>
      <ContentErrorBoundary label="highlights" resetKey={activeContent.id}>
        <Suspense fallback={null}>
          <ReaderHighlights
            entry={activeContent}
            pending={isArticleBodyPending}
            scrollMode={isBelowMedium || hasCoarsePointer}
            scrollRef={scrollContainerRef}
          />
        </Suspense>
      </ContentErrorBoundary>
      <HoldRipple
        hint={polyglot.t("morning_edition.hold_hint")}
        hold={hold}
        reducedMotion={prefersReducedMotion}
      />
      {isSummarySheetLoaded && (
        <Suspense fallback={null}>
          <SummarySheet
            inReader
            articleSummary={articleSummary}
            entry={holdSummaryEntry}
            getArticleBody={getArticleBody}
            userId={summaryUserId}
            onAfterClose={handleAfterSummaryClose}
            onClose={closeHoldSummary}
            onJumpToParagraph={handleJumpToParagraph}
            onLater={saveHoldSummaryForLater}
            onRead={closeHoldSummary}
          />
        </Suspense>
      )}
    </article>
  )
})
ArticleDetail.displayName = "ArticleDetail"

export default ArticleDetail

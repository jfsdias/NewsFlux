import { Message, Tag, Typography } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { attributesToProps, domToReact } from "html-react-parser"
import { littlefoot } from "littlefoot"
import {
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { Link, useLocation, useNavigate, useParams } from "react-router"

import ActionButtons from "./ActionButtons"
import ArticleEnclosures from "./ArticleEnclosures"
import ArticleEnd from "./ArticleEnd"
import ArticleTable from "./ArticleTable"
import {
  ArticleTranslationBanner,
  ArticleTranslationBody,
  ArticleTranslationPending,
} from "./ArticleTranslation"
import DeferredCodeBlock from "./DeferredCodeBlock"
import EnclosurePlayer from "./EnclosurePlayer"
import ImageLinkTag from "./ImageLinkTag"
import ImageOverlayButton from "./ImageOverlayButton"
import ImmersiveHero from "./ImmersiveHero"
import ReadingProgress from "./ReadingProgress"

import HoldRipple from "@/components/MorningEdition/HoldRipple"
import AdaptiveScrollArea from "@/components/ui/AdaptiveScrollArea"
import ContentErrorBoundary from "@/components/ui/ContentErrorBoundary"
import FadeTransition from "@/components/ui/FadeTransition"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import PlyrPlayer from "@/components/ui/LazyPlyrPlayer"
import useArticleSummary from "@/hooks/useArticleSummary"
import useArticleTranslation from "@/hooks/useArticleTranslation"
import useEntryActions, { updateEntriesStatusOptimistically } from "@/hooks/useEntryActions"
import useHoldToSummarize from "@/hooks/useHoldToSummarize"
import { polyglotState } from "@/hooks/useLanguage"
import usePhotoSlider from "@/hooks/usePhotoSlider"
import usePullToNext from "@/hooks/usePullToNext"
import useReaderCommands from "@/hooks/useReaderCommands"
import useReaderContinuity from "@/hooks/useReaderContinuity"
import useReaderResizeAnchor from "@/hooks/useReaderResizeAnchor"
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
import { markShortcutResultShown } from "@/store/shortcutSummaryState"
import getExplicitArticleDoi from "@/utils/article-doi"
import { parseSanitizedArticleHtml } from "@/utils/article-html-sanitizer"
import returnToArticleImage from "@/utils/article-image-return"
import { startsSummaryOnOpen } from "@/utils/article-summary-consent"
import formatCategoryDisplayName from "@/utils/category-display-name"
import extractCodeContent from "@/utils/code-content"
import { getCodeLanguage } from "@/utils/code-languages"
import { formatShortDate, generateReadingTime } from "@/utils/date"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import { isReaderHoldEnabled } from "@/utils/hold-to-summarize"
import { getHomeIdentityKey } from "@/utils/home-page"
import buildArticleImageModel from "@/utils/images"
import { resolveWideScreenMode } from "@/utils/immersive-reader"
import { getReaderSourceIdentity } from "@/utils/source-identity"
import { getSafeExternalUrl } from "@/utils/url"
import "./ArticleDetail.css"
import "./ImmersiveReader.css"
import "./ReaderStyles.css"
import "./littlefoot.css"

const ArticleLightbox = lazy(() => import("./ArticleLightbox"))
const SummarySheet = lazy(() => import("@/components/MorningEdition/SummarySheet"))
const EMPTY_ATTACHMENTS = { items: [], primaryMedia: null }

const renderCodeBlock = (preElement) => {
  const codeElement = preElement.children?.find((child) => child.name === "code") ?? preElement

  return (
    <DeferredCodeBlock languageHint={getCodeLanguage(preElement)}>
      {extractCodeContent(codeElement)}
    </DeferredCodeBlock>
  )
}

// The immersive hero already shows the lead image; the body does not repeat it.
const isHeroImage = (node, heroSource) => Boolean(heroSource) && node.attribs?.src === heroSource
const HIDDEN_HERO_IMAGE = <></>

const handleLinkWithImage = (node, getImageIndex, togglePhotoSlider, heroSource) => {
  const imgNodes = node.children.filter((child) => child.type === "tag" && child.name === "img")
  if (imgNodes.length === 1 && isHeroImage(imgNodes[0], heroSource)) {
    return HIDDEN_HERO_IMAGE
  }

  if (imgNodes.length > 0) {
    // If there are multiple images, render them with link display
    if (imgNodes.length > 1) {
      return (
        <div className="image-wrapper">
          <div className="image-container">
            {imgNodes.map((imgNode, index) => (
              <div key={`link-img-${index}`}>
                {handleImage(imgNode, getImageIndex, togglePhotoSlider)}
              </div>
            ))}
            <ImageLinkTag href={node.attribs.href} />
          </div>
        </div>
      )
    }

    // Single image case
    const index = getImageIndex(imgNodes[0].attribs.src)
    if (index < 0) {
      return node
    }

    return (
      <ImageOverlayButton
        isLinkWrapper
        index={index}
        node={node}
        togglePhotoSlider={togglePhotoSlider}
      />
    )
  }
  return node
}

const handleBskyVideo = (node) => {
  const isBskyVideo = /video\.bsky\.app.*thumbnail\.jpg$/.test(node.attribs.src)
  if (isBskyVideo) {
    const thumbnailUrl = node.attribs.src
    const playlistUrl = thumbnailUrl.replace("thumbnail.jpg", "playlist.m3u8")

    return <PlyrPlayer poster={thumbnailUrl} src={playlistUrl} />
  }
  return null
}

const getOptimizedImageProps = (node) => {
  const imageProps = attributesToProps(node.attribs, "img")
  return {
    ...imageProps,
    decoding: imageProps.decoding ?? "async",
    loading: imageProps.loading ?? "lazy",
  }
}

const handleImage = (node, getImageIndex, togglePhotoSlider, heroSource) => {
  if (isHeroImage(node, heroSource)) {
    return HIDDEN_HERO_IMAGE
  }
  const bskyVideoPlayer = handleBskyVideo(node)
  if (bskyVideoPlayer) {
    return bskyVideoPlayer
  }

  const index = getImageIndex(node.attribs.src)
  if (index < 0) {
    return <img {...getOptimizedImageProps(node)} />
  }

  return <ImageOverlayButton index={index} node={node} togglePhotoSlider={togglePhotoSlider} />
}

const handleTableBasedCode = (node) => {
  const tbody = node.children.find((child) => child.name === "tbody")
  if (!tbody) {
    return null
  }

  const tr = tbody.children.find((child) => child.name === "tr")
  if (!tr) {
    return null
  }

  // Filter for td elements to handle whitespace text nodes
  const tdElements = tr.children.filter((child) => child.name === "td")
  if (tdElements.length !== 2) {
    return null
  }

  const [, codeTd] = tdElements
  const codePre = codeTd.children.find((child) => child.name === "pre")

  if (!codePre) {
    return null
  }

  return codePre
}

// Preserve presentational tables; normalize and wrap data tables for horizontal scrolling.
const handleContentTable = (node, parserOptions) => {
  const tableRole = node.attribs?.role?.trim().toLowerCase()
  if (tableRole === "none" || tableRole === "presentation") {
    return node
  }

  const tbody = node.children.find((child) => child.name === "tbody")
  if (tbody) {
    for (const row of tbody.children) {
      if (row.name !== "tr") {
        continue
      }

      // Keep empty cells because their positions and spans are part of the table's semantics.
      row.children = row.children.filter(({ name }) => name === "td" || name === "th")
    }
  }

  return <ArticleTable node={node} options={parserOptions} />
}

// Helper function to process figcaption content
const processFigcaptionContent = (children) => {
  if (!children) {
    return null
  }

  return children.map((child, index) => {
    if (child.type === "text") {
      return child.data
    }
    if (child.type === "tag") {
      const Tag = child.name
      const props = attributesToProps(child.attribs, child.name)

      if (child.name === "br") {
        return <br key={index} />
      }

      if (!child.children?.length) {
        return <Tag key={index} {...props} />
      }

      return (
        <Tag key={index} {...props}>
          {child.children ? processFigcaptionContent(child.children) : null}
        </Tag>
      )
    }
    return null
  })
}

const handleFigure = (node, getImageIndex, togglePhotoSlider, options, heroSource) => {
  const firstChild = node.children[0]
  const hasImages = node.children.some((child) => child.name === "img")
  const images = node.children.filter((child) => child.name === "img")
  const hasCaption = node.children.some((child) => child.name === "figcaption")
  if (images.length > 0 && !hasCaption && images.every((image) => isHeroImage(image, heroSource))) {
    return HIDDEN_HERO_IMAGE
  }

  // Handle code blocks wrapped in figure
  if (firstChild?.name === "pre") {
    const codeElement = firstChild.children?.find((child) => child.name === "code") ?? firstChild
    return extractCodeContent(codeElement) ? renderCodeBlock(firstChild) : null
  }

  // Handle table-based code blocks with line numbers
  if (firstChild?.name === "table") {
    const codePre = handleTableBasedCode(firstChild)
    if (!codePre) {
      return null
    }

    const codeElement = codePre.children?.find((child) => child.name === "code") ?? codePre
    return extractCodeContent(codeElement) ? renderCodeBlock(codePre) : null
  }

  // Handle multiple images in figure with figcaption support
  if (hasImages) {
    // The lead image lives in the immersive hero; a caption it leaves behind is kept (not hidden)
    // as the hero's credit line, styled apart from a figure caption.
    const isLiftedHero = images.every((image) => isHeroImage(image, heroSource))
    return (
      <figure className={isLiftedHero ? "article-hero-credit" : undefined}>
        {node.children.map((child, index) => {
          if (child.name === "img") {
            return (
              <div key={`figure-img-${index}`}>
                {handleImage(child, getImageIndex, togglePhotoSlider, heroSource)}
              </div>
            )
          }
          if (child.name === "figcaption") {
            return (
              <figcaption key={`figure-caption-${index}`}>
                {processFigcaptionContent(child.children)}
              </figcaption>
            )
          }
          return domToReact([child], options)
        })}
      </figure>
    )
  }

  return null
}

const handleCodeBlock = (node) => {
  // Remove line number text for code blocks in VuePress / VitePress
  let currentNode = node.next
  while (currentNode) {
    const nextNode = currentNode.next
    const isLineNumber = currentNode.type === "text" && /^\d+(<br>|\n)*/.test(currentNode.data)
    const isBreak = currentNode.type === "tag" && currentNode.name === "br"

    if (isLineNumber || isBreak) {
      currentNode.data = ""
      currentNode.type = "text"
    }
    currentNode = nextNode
  }

  return renderCodeBlock(node)
}

const handleVideo = (node) => {
  const sourceNode = node.children?.find((child) => child.name === "source" && child.attribs?.src)

  const videoSrc = sourceNode?.attribs.src || node.attribs.src

  if (!videoSrc) {
    return node
  }

  return (
    <PlyrPlayer poster={node.attribs.poster} sourceType={sourceNode?.attribs.type} src={videoSrc} />
  )
}

const getHtmlParserOptions = (getImageIndex, togglePhotoSlider, heroSource = null) => {
  const options = {
    replace: (node) => {
      if (node.type !== "tag") {
        return node
      }

      switch (node.name) {
        case "h1": {
          return (
            <h2 {...attributesToProps(node.attribs, "h2")}>{domToReact(node.children, options)}</h2>
          )
        }
        case "a": {
          return node.children.length > 0
            ? handleLinkWithImage(node, getImageIndex, togglePhotoSlider, heroSource)
            : node
        }
        case "img": {
          return handleImage(node, getImageIndex, togglePhotoSlider, heroSource)
        }
        case "pre": {
          return handleCodeBlock(node)
        }
        case "figure": {
          return handleFigure(node, getImageIndex, togglePhotoSlider, options, heroSource)
        }
        case "video": {
          return handleVideo(node)
        }
        case "table": {
          return handleContentTable(node, options)
        }
        default: {
          return node
        }
      }
    },
  }
  return options
}

const ArticleDetail = forwardRef((_, ref) => {
  const navigate = useNavigate()
  const location = useLocation()
  const { entryId: routeEntryId } = useParams()
  const { isBelowMedium } = useScreenWidth()
  const prefersReducedMotion = useStore(prefersReducedMotionState)
  const { polyglot } = useStore(polyglotState)

  const articleTitleId = useId()
  const activeContent = useStore(activeContentState)
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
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
  useReaderContinuity({
    identityKey: getHomeIdentityKey(continuityIdentity),
    entryId: activeContent.id,
    content: activeContentHtml,
    pending: isArticleBodyPending,
    scrollRef: scrollContainerRef,
    scrollMode: isBelowMedium || hasCoarsePointer,
    sessionRevision,
  })
  useReaderResizeAnchor({
    entryId: activeContent.id,
    scrollMode: isBelowMedium || hasCoarsePointer,
    scrollRef: scrollContainerRef,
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
    readerWideMode,
    showFeedIcon,
    titleAlignment,
  } = useStore(articleDetailSettingsState)
  const immersive = immersiveReader
  const readerTint = useReaderTint(activeContent, { enabled: immersive })
  const articleRef = useRef(null)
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
  const photoSliderSessionRef = useRef(null)
  const preparedPhotoSliderSessionRef = useRef(false)
  const previousPhotoSliderVisibleRef = useRef(false)
  const [enclosuresOpenState, setEnclosuresOpenState] = useState({ articleId: null, open: false })
  const [hasOpenedPhotoSlider, setHasOpenedPhotoSlider] = useState(false)
  const [optimizedReadingKey, setOptimizedReadingKey] = useState(null)
  const optimizedReadingScope = `${sessionRevision}:${location.key}:${activeContent.id}`
  const canOptimizeReading = !isArticleBodyPending && Boolean(renderableContentHtml)
  const optimizedReading = canOptimizeReading && optimizedReadingKey === optimizedReadingScope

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
        if (markReadBy === "view" && currentActiveContent.status === "unread") {
          updateEntriesStatusOptimistically([currentActiveContent], "read", () => {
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
  }, [activeContent, location.pathname, markReadBy, polyglot, routeEntryId, sessionRevision])

  const {
    completePhotoSliderClose,
    isPhotoSliderCloseRequested,
    isPhotoSliderVisible,
    markPhotoSliderClosing,
    openPhotoSlider,
    resetPhotoSlider,
    selectedIndex,
    setSelectedIndex,
  } = usePhotoSlider()

  // The summary sheet is the reader's one summary surface. Summarize (the reader bar, its compact
  // bar or More sheet) and hold-to-summarize (touch and pen: a held press in the reading column)
  // open it, and that tap is the consent: the summary is sent at once and shown there. Nothing is
  // summarized, sent or shown when an article opens. Like the button, the hold exists only while
  // this article can be summarized: without AI a held finger does nothing.
  const [holdSummaryEntryId, setHoldSummaryEntryId] = useState(null)
  // Loaded on first use, then kept mounted so closing animates out and hands focus back to the
  // control that opened it.
  const [isSummarySheetLoaded, setIsSummarySheetLoaded] = useState(false)
  const getHoldElement = useCallback(() => scrollContainerRef.current?.getScrollElement(), [])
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
      canSummarize: articleSummary.canSummarize,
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

  const capturePhotoSliderSession = useCallback(
    (index, { targetElement = null } = {}) => {
      const scrollElement = scrollContainerRef.current?.getScrollElement()
      if (!scrollElement) {
        return false
      }

      const openingTarget = targetElement?.isConnected ? targetElement : null
      photoSliderSessionRef.current = {
        articleId: activeContent.id,
        currentIndex: index,
        hasViewedDifferentSlide: false,
        openingIndex: index,
        openingInstanceId: openingTarget?.dataset.articleImageInstance ?? null,
        openingScrollTop: scrollElement.scrollTop,
        openingTarget,
        openingViewportCenter: scrollElement.scrollTop + scrollElement.clientHeight / 2,
        pendingReturnIndex: null,
      }
      return true
    },
    [activeContent.id],
  )

  const togglePhotoSlider = useCallback(
    (index, source) => {
      preparedPhotoSliderSessionRef.current = capturePhotoSliderSession(index, source)
      setHasOpenedPhotoSlider(true)
      openPhotoSlider(index)
    },
    [capturePhotoSliderSession, openPhotoSlider],
  )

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

  const handlePhotoSliderView = ({ index }) => {
    const session = photoSliderSessionRef.current
    if (session) {
      session.currentIndex = index
      if (index !== session.openingIndex) {
        session.hasViewedDifferentSlide = true
      }
    }
    setSelectedIndex(index)
  }

  const handlePhotoSliderExiting = () => {
    markPhotoSliderClosing()

    const session = photoSliderSessionRef.current
    if (!session || session.articleId !== activeContent.id) {
      return
    }

    const index = session.currentIndex
    session.pendingReturnIndex = index

    const isAttachmentSlide = visibleAttachments.some(
      ({ galleryIndex }) => Number.isInteger(galleryIndex) && galleryIndex === index,
    )
    if (isAttachmentSlide) {
      setEnclosuresOpenState({ articleId: activeContent.id, open: true })
    }
  }

  const handlePhotoSliderExited = () => {
    const session = photoSliderSessionRef.current
    const scrollElement = scrollContainerRef.current?.getScrollElement()

    if (
      !session ||
      session.pendingReturnIndex === null ||
      !scrollElement ||
      session.articleId !== activeContent.id
    ) {
      return
    }

    const galleryIndex = session.pendingReturnIndex
    session.pendingReturnIndex = null
    const isCurrentSession = () => photoSliderSessionRef.current === session

    void returnToArticleImage({
      galleryIndex,
      hasViewedDifferentSlide: session.hasViewedDifferentSlide,
      isCurrent: isCurrentSession,
      openingIndex: session.openingIndex,
      openingInstanceId: session.openingInstanceId,
      openingScrollTop: session.openingScrollTop,
      openingTarget: session.openingTarget,
      openingViewportCenter: session.openingViewportCenter,
      scrollElement,
    }).then(() => {
      if (isCurrentSession()) {
        photoSliderSessionRef.current = null
      }
      return null
    })
  }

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

  useLayoutEffect(() => {
    return () => {
      photoSliderSessionRef.current = null
      preparedPhotoSliderSessionRef.current = false
      previousPhotoSliderVisibleRef.current = false
      resetPhotoSlider()
    }
  }, [activeContent.id, resetPhotoSlider])

  useLayoutEffect(() => {
    const wasPhotoSliderVisible = previousPhotoSliderVisibleRef.current

    if (isPhotoSliderVisible && !wasPhotoSliderVisible) {
      if (!preparedPhotoSliderSessionRef.current) {
        capturePhotoSliderSession(selectedIndex)
      }
      preparedPhotoSliderSessionRef.current = false
    } else if (!isPhotoSliderVisible) {
      preparedPhotoSliderSessionRef.current = false
    }

    previousPhotoSliderVisibleRef.current = isPhotoSliderVisible
  }, [capturePhotoSliderSession, isPhotoSliderVisible, selectedIndex])

  useEffect(() => {
    if (isPhotoSliderVisible) {
      setHasOpenedPhotoSlider(true)
    }
  }, [isPhotoSliderVisible])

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
        available: articleSummary.canSummarize && !isArticleBodyPending,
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
        ...(immersive ? readerTint.style : null),
      }}
    >
      <ReadingProgress
        articleId={activeContent.id}
        pending={isArticleBodyPending}
        scrollRef={scrollContainerRef}
      />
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
            <ImmersiveHero alt={displayTitle} src={coverSource}>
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
              pull={immersive ? pull : null}
              sourceName={readerSourceIdentity.displayName}
              sourceUrl={sourceUrl}
              style={{ maxWidth: responsiveMaxWidth }}
              variant={immersive ? "immersive" : "classic"}
            />
          )}
        </FadeTransition>
      </AdaptiveScrollArea>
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
            onClose={closeHoldSummary}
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

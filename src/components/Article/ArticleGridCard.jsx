import { IconClockCircle, IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react"

import ResponsiveCover from "./ResponsiveCover"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import TimeLabel from "@/components/ui/TimeLabel"
import useDateLabels from "@/hooks/useDateLabels"
import useExcerptLines from "@/hooks/useExcerptLines"
import useSourceOnlyRevision from "@/hooks/useSourceOnlyRevision"
import { articleGridCardSettingsState } from "@/store/settingsState"
import { getLoadedFileWidth } from "@/utils/images"
import EMPTY_PICTURE_SRC from "@/utils/responsive-cover-placeholder"

import "./ArticleGridCard.css"

// Photos are cropped to the 16:9 frame (centered); only extreme ratios (tall infographics, thin
// strips, logos) stay letterboxed so their content is never cut off.
const MIN_COVER_ASPECT_RATIO = 2 / 3
const MAX_COVER_ASPECT_RATIO = 3
const MIN_BLEED_PHOTO_WIDTH = 300
const MAX_CARD_DECK_LINES = 2
const DECK_MEASUREMENT_CACHE_LIMIT = 1000
const deckMeasurementCache = new Map()
const EMPTY_CARD_DECK_CANDIDATES = []

const getNaturalLineCount = (text, referenceElement) => {
  const width = Math.round(referenceElement.getBoundingClientRect().width)
  if (width <= 0) {
    return null
  }

  const computed = getComputedStyle(referenceElement)
  const typography = [
    computed.fontFamily,
    computed.fontSize,
    computed.fontWeight,
    computed.fontStyle,
    computed.fontVariant,
    computed.lineHeight,
    computed.letterSpacing,
    computed.wordSpacing,
    computed.textTransform,
    computed.whiteSpace,
    computed.overflowWrap,
    computed.wordBreak,
    computed.hyphens,
    computed.textIndent,
  ].join("|")
  const cacheKey = `${text}\u0000${width}\u0000${typography}`
  const cachedLineCount = deckMeasurementCache.get(cacheKey)
  if (cachedLineCount !== undefined) {
    return cachedLineCount
  }

  const measurement = document.createElement("p")
  measurement.className = "grid-card-summary"
  measurement.textContent = text
  measurement.style.position = "fixed"
  measurement.style.left = "-100000px"
  measurement.style.top = "0"
  measurement.style.width = `${width}px`
  measurement.style.maxWidth = "none"
  measurement.style.height = "auto"
  measurement.style.maxHeight = "none"
  measurement.style.display = "block"
  measurement.style.overflow = "visible"
  measurement.style.visibility = "hidden"
  measurement.style.pointerEvents = "none"
  measurement.style.margin = "0"
  measurement.style.padding = "0"
  measurement.style.border = "0"
  measurement.style.boxSizing = "border-box"
  measurement.style.setProperty("-webkit-line-clamp", "unset")
  measurement.style.setProperty("line-clamp", "none")
  measurement.style.setProperty("-webkit-box-orient", "initial")

  for (const property of [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "fontVariant",
    "lineHeight",
    "letterSpacing",
    "wordSpacing",
    "textTransform",
    "whiteSpace",
    "overflowWrap",
    "wordBreak",
    "hyphens",
    "textIndent",
  ]) {
    measurement.style[property] = computed[property]
  }

  document.body.append(measurement)
  const { height } = measurement.getBoundingClientRect()
  measurement.remove()

  const lineHeight = Number.parseFloat(computed.lineHeight)
  const lineCount =
    Number.isFinite(lineHeight) && lineHeight > 0
      ? Math.max(1, Math.ceil(height / lineHeight - 0.01))
      : null

  if (lineCount !== null) {
    deckMeasurementCache.set(cacheKey, lineCount)
    if (deckMeasurementCache.size > DECK_MEASUREMENT_CACHE_LIMIT) {
      deckMeasurementCache.delete(deckMeasurementCache.keys().next().value)
    }
  }

  return lineCount
}

const getAspectRatio = (width, height) => {
  const numericWidth = Number(width)
  const numericHeight = Number(height)
  if (
    !Number.isFinite(numericWidth) ||
    numericWidth <= 0 ||
    !Number.isFinite(numericHeight) ||
    numericHeight <= 0
  ) {
    return null
  }

  return numericWidth / numericHeight
}

const shouldCropCover = (aspectRatio) =>
  aspectRatio !== null &&
  aspectRatio >= MIN_COVER_ASPECT_RATIO &&
  aspectRatio <= MAX_COVER_ASPECT_RATIO

const getCoverCandidates = (entry) =>
  Array.isArray(entry.coverCardCandidates)
    ? entry.coverCardCandidates
    : entry.coverCandidates?.length
      ? entry.coverCandidates
      : entry.coverSource
        ? [{ height: entry.coverHeight, src: entry.coverSource, width: entry.coverWidth }]
        : []

// `media`: "auto" shows a frame when the entry has a cover candidate and keeps it if every
// candidate fails; "reserve" always keeps the frame (editorial leads and tiles never change
// height); "none" never shows media.
// `deck`: "setting" follows the card summary setting; "always" / "never" decide it for the caller.
// `deckBeside`: the most lines of the deck while the copy stands beside the photo, not under it: the
// column is narrow, and the photo leaves room below the headline.
// `excerpt`: the lines of its text that a story without a photo shows under the headline.
// `compactTime`: "30 min" instead of "30 minutes ago", for a narrow column: the long form pushes the
// time under the source's name.
// `bleed`: the photo's own colour fills the card behind the text (FeedMagazine.css). It is a small,
// blurred copy of the file already on screen: reading its pixels would need the server's permission.
const ArticleGridCard = ({
  bleed = false,
  compactTime = false,
  deck = "setting",
  deckBeside = MAX_CARD_DECK_LINES,
  excerpt = 0,
  previewContent,
  displayTitle,
  entry,
  feed,
  hideSource = false,
  media = "auto",
  metaBadge,
  onCoverFailed,
  failedCover = false,
  quickActions,
  copiesButton,
  sourceDescriptionId,
  sourceName,
}) => {
  const {
    showCardSummary: showCardSummarySetting,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    summaryLines,
  } = useStore(articleGridCardSettingsState)
  const { generateReadingTime } = useDateLabels()
  const excerptLines = useExcerptLines(entry, {
    hasImage: false,
    lines: summaryLines,
    textLines: excerpt,
  })
  const isDeckWanted = deck === "always" || (deck === "setting" && showCardSummarySetting)
  const deckLines = useExcerptLines(entry, {
    hasImage: true,
    lines: isDeckWanted ? deckBeside : 0,
    max: deckBeside,
  })
  const showCardSummary = deck !== "never" && deckLines > 0
  const candidateKey = JSON.stringify([
    entry.id,
    getCoverCandidates(entry),
    useSourceOnlyRevision(getCoverCandidates(entry)),
  ])
  const [coverState, setCoverState] = useState(() => ({
    candidateKey,
    failedSources: [],
    loaded: null,
  }))
  const [selectedDeck, setSelectedDeck] = useState(null)
  const gridCardCopyRef = useRef(null)
  const deckMeasurementProbeRef = useRef(null)
  const candidates = getCoverCandidates(entry)
  const activeCoverState =
    coverState.candidateKey === candidateKey
      ? coverState
      : { candidateKey, failedSources: [], loaded: null }
  const currentCover =
    candidates.find(({ src }) => !activeCoverState.failedSources.includes(src)) ?? null
  const loadedCover =
    activeCoverState.loaded?.src === currentCover?.src ? activeCoverState.loaded : null
  const aspectRatio = getAspectRatio(
    loadedCover?.width ?? currentCover?.width,
    loadedCover?.height ?? currentCover?.height,
  )
  const isReady = aspectRatio !== null || loadedCover !== null
  // Its size is only known now: too small for a large frame, it is shown at its own size.
  const isTooSmall = bleed && loadedCover !== null && loadedCover.fileWidth < MIN_BLEED_PHOTO_WIDTH
  const shouldCrop = shouldCropCover(aspectRatio) && !isTooSmall
  const hasCover = !failedCover && media !== "none" && currentCover !== null
  // Once a card has a cover candidate its frame stays, even when every candidate fails: a
  // virtualized row that shrinks on screen is drawn over its neighbours for a frame.
  const showMedia = media === "reserve" || (media !== "none" && candidates.length > 0)
  const hasExhaustedCovers = media !== "none" && candidates.length > 0 && currentCover === null
  useEffect(() => {
    if (hasExhaustedCovers) {
      onCoverFailed?.()
    }
  }, [hasExhaustedCovers, onCoverFailed])
  const cardDeckCandidates = Array.isArray(entry.cardDeckCandidates)
    ? entry.cardDeckCandidates
    : EMPTY_CARD_DECK_CANDIDATES
  const hasCardDeckCandidates = cardDeckCandidates.length > 0 || Boolean(entry.cardDeckFallback)

  useLayoutEffect(() => {
    const copyElement = gridCardCopyRef.current
    const measurementProbe = deckMeasurementProbeRef.current
    if (!showCardSummary || !copyElement || !measurementProbe || !hasCardDeckCandidates) {
      setSelectedDeck(null)
      return
    }

    let disposed = false
    const measureAndSelectDeck = () => {
      measurementProbe.style.width = `${copyElement.clientWidth}px`
      const isBeside = getComputedStyle(copyElement.parentElement).flexDirection === "row"
      const maxLines = Math.max(isBeside ? deckLines : 0, MAX_CARD_DECK_LINES)
      const candidates = [...cardDeckCandidates, entry.cardDeckFallback].filter(Boolean)
      const fittedDeck = candidates
        .map((candidate) => ({
          ...candidate,
          naturalLineCount: getNaturalLineCount(candidate.text, measurementProbe),
        }))
        .find(({ naturalLineCount }) => naturalLineCount !== null && naturalLineCount <= maxLines)

      if (!disposed) {
        setSelectedDeck((current) =>
          current?.text === fittedDeck?.text &&
          current?.source === fittedDeck?.source &&
          current?.naturalLineCount === fittedDeck?.naturalLineCount
            ? current
            : (fittedDeck ?? null),
        )
      }
    }

    const resizeObserver = new ResizeObserver(measureAndSelectDeck)
    resizeObserver.observe(copyElement)
    measureAndSelectDeck()

    const { fonts } = document
    const measureAfterFontLoad = () => measureAndSelectDeck()
    fonts?.addEventListener?.("loadingdone", measureAfterFontLoad)
    void fonts?.ready?.then(measureAfterFontLoad)

    return () => {
      disposed = true
      resizeObserver.disconnect()
      fonts?.removeEventListener?.("loadingdone", measureAfterFontLoad)
    }
  }, [
    cardDeckCandidates,
    deckLines,
    entry.cardDeckFallback,
    hasCardDeckCandidates,
    showCardSummary,
  ])

  const handleCoverLoad = ({ currentTarget }) => {
    if (
      currentCover?.picture?.emptyFallback &&
      currentTarget.currentSrc.startsWith(EMPTY_PICTURE_SRC)
    ) {
      handleCoverError()
      return
    }
    const { naturalHeight, naturalWidth } = currentTarget

    setCoverState((previous) => ({
      candidateKey,
      failedSources: previous.candidateKey === candidateKey ? previous.failedSources : [],
      loaded: {
        displayed: currentTarget.currentSrc,
        fileWidth: getLoadedFileWidth(currentTarget),
        height: naturalHeight,
        src: currentCover.src,
        width: naturalWidth,
      },
    }))
  }

  const handleCoverError = () => {
    setCoverState((previous) => ({
      candidateKey,
      failedSources:
        previous.candidateKey === candidateKey
          ? [...new Set([...previous.failedSources, currentCover.src])]
          : [currentCover.src],
      loaded: null,
    }))
  }

  return (
    <div className={classNames("grid-card-content", { "grid-card-content-no-cover": !showMedia })}>
      {bleed && hasCover && loadedCover?.displayed && (
        <img alt="" aria-hidden="true" className="grid-card-bleed" src={loadedCover.displayed} />
      )}
      {showMedia && (
        <div className="grid-card-media">
          {hasCover && (
            <ResponsiveCover picture={currentCover.picture}>
              <img
                alt=""
                decoding="async"
                height={currentCover.height || undefined}
                loading="lazy"
                sizes={currentCover.picture?.sizes}
                src={currentCover.src}
                srcSet={currentCover.picture?.srcSet}
                width={currentCover.width || undefined}
                className={classNames("grid-card-cover", {
                  "grid-card-cover-ready": isReady,
                  "grid-card-cover-cropped": shouldCrop,
                  "grid-card-cover-small": isTooSmall,
                })}
                onError={handleCoverError}
                onLoad={handleCoverLoad}
              />
            </ResponsiveCover>
          )}
        </div>
      )}

      <div ref={gridCardCopyRef} className="grid-card-copy">
        <div className={classNames("grid-card-meta", { "grid-card-meta-no-source": hideSource })}>
          <div className="grid-card-source">
            {showFeedIcon && !hideSource && (
              <FeedSourceMark className="grid-card-feed-icon" feed={feed} size={20} />
            )}
            {metaBadge}
            <span className="grid-card-source-title" hidden={hideSource} id={sourceDescriptionId}>
              {sourceName}
            </span>
          </div>
          <div className="grid-card-meta-trailing">
            <TimeLabel
              className="grid-card-time"
              compact={compactTime}
              detailed={showDetailedRelativeTime}
              value={entry.published_at}
            />
            {quickActions}
          </div>
        </div>

        <h3 className="article-entry-title grid-card-title">{displayTitle}</h3>

        {showCardSummary && hasCardDeckCandidates && (
          <p
            ref={deckMeasurementProbeRef}
            aria-hidden="true"
            className="grid-card-summary grid-card-summary-measure-probe"
            style={{
              border: 0,
              display: "block",
              left: "-100000px",
              margin: 0,
              overflow: "visible",
              padding: 0,
              pointerEvents: "none",
              position: "fixed",
              top: 0,
              visibility: "hidden",
              width: "100%",
            }}
          >
            {cardDeckCandidates[0]?.text ?? entry.cardDeckFallback?.text}
          </p>
        )}
        {excerpt > 0 && excerptLines > 0 && previewContent && (
          <p
            className="grid-card-summary"
            style={{ lineClamp: excerptLines, WebkitLineClamp: excerptLines }}
          >
            {previewContent}
          </p>
        )}
        {showCardSummary && selectedDeck && (
          <p
            className="grid-card-summary"
            data-card-deck-source={selectedDeck.source}
            data-card-deck-text={selectedDeck.text}
            data-natural-lines={selectedDeck.naturalLineCount}
            style={{ lineClamp: deckLines, WebkitLineClamp: deckLines }}
          >
            {selectedDeck.text}
          </p>
        )}

        <div className="grid-card-footer">
          {showEstimatedReadingTime && (
            <span className="grid-card-reading-time">
              <IconClockCircle aria-hidden="true" />
              <span>{generateReadingTime(entry.reading_time)}</span>
            </span>
          )}
          {copiesButton}
          <IconStarFill
            aria-hidden="true"
            className="grid-card-star"
            style={{ opacity: entry.starred ? 1 : 0 }}
          />
        </div>
      </div>
    </div>
  )
}

export default memo(ArticleGridCard)

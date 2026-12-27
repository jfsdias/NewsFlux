import { Message } from "@arco-design/web-react"
import { IconLeft, IconRight, IconThunderbolt } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router"

import CaughtUpPage from "./CaughtUpPage"
import { FolderChips, FolderPill } from "./FolderChipRow"
import IconLaptop from "./IconLaptop"
import MagazinePage from "./MagazinePage"
import MorningDeck from "./MorningDeck"
import SummarySheet from "./SummarySheet"
import UndoToast from "./UndoToast"

import SkippedNotice from "@/components/SkippedNotice"
import useCatchUpPlace from "@/hooks/useCatchUpPlace"
import useDeskPosture from "@/hooks/useDeskPosture"
import useEntryActions, { updateEntriesStatusOptimistically } from "@/hooks/useEntryActions"
import { polyglotState } from "@/hooks/useLanguage"
import useMeasuredSize from "@/hooks/useMeasuredSize"
import usePageSwipe from "@/hooks/usePageSwipe"
import { prefersReducedMotionState } from "@/hooks/useScreenWidth"
import useSidewaysTouchClaim from "@/hooks/useSidewaysTouchClaim"
import useWindowClass from "@/hooks/useWindowClass"
import {
  contentState,
  filteredEntriesState,
  notNewsProjectionState,
  standsOutState,
} from "@/store/contentState"
import { unreadTotalState, visibleCategoriesState } from "@/store/dataState"
import { morningDeskModeState, setMorningDeskMode } from "@/store/morningEditionState"
import { settingsState, showCountsState } from "@/store/settingsState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { isRightToLeftBrowsing } from "@/utils/content-browsing-direction"
import { canOfferDeskToggle, isDeskSwapped, resolveDeskMode } from "@/utils/desk-posture"
import listErrorMessage from "@/utils/list-error-message"
import { normalizeEventKey, resolveTurnKeyAction } from "@/utils/magazine-keys"
import { computePageLayout } from "@/utils/magazine-layout"
import {
  buildMagazinePages,
  findPageOf,
  findSectionStart,
  isStoryOnPage,
  mergeSessionIds,
  selectTurnMarkIds,
} from "@/utils/magazine-pages"
import { isInHorizontalScrollable } from "@/utils/sideways-touch"

import "./morning-edition.css"

const EDITABLE_TARGET = "input, select, textarea, [contenteditable]:not([contenteditable='false'])"
const ALL_SECTIONS = "all"
// The place past the last page, the caught-up page (see useCatchUpPlace).
const END = "end"

// Keys turn pages with the same bindings as the app's list hotkeys (hotkeys-schema.js): J advances
// and K goes back, the horizontal arrows follow contentBrowsingDirection, and Enter on a story's
// headline opens it (a link); Z undoes the last turn.
const keyToAction = (event, contentBrowsingDirection) => {
  const key = normalizeEventKey(event)
  if ((event.metaKey || event.ctrlKey) && key === "z") {
    return "undo"
  }
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return null
  }
  return resolveTurnKeyAction(key, contentBrowsingDirection)
}

// Anything on a page that scrolls or is swiped sideways by itself keeps its own touches.
const canClaimStageTouch = (target) =>
  !isInHorizontalScrollable(target) && !target.closest?.(".aside-stories")

/**
 * Catch up as a magazine: this session's unread stories, oldest first, grouped by folder into
 * sections and cut into pages that fit the screen. Turning a page forward marks what was on it
 * read (starred stories stay unread), with Undo; turning back marks nothing.
 * Rendered by Content as its list (see pages/Morning), so opening a story uses the app's reader and
 * every status change goes through the same entry mutations as the lists.
 * On the open book it is a two-page spread, and one page beside an open story (`isBesideReader`).
 */
const MorningEdition = ({ handleEntryClick, isBesideReader, isCovered, retryArticleList }) => {
  const { polyglot } = useStore(polyglotState)
  const navigate = useNavigate()
  const { isDesktop } = useWindowClass()
  const prefersReducedMotion = useStore(prefersReducedMotionState)
  const prefersDesk = useStore(morningDeskModeState)
  // Settings › Reading: which half holds the deck (the bottom one unless swapped) and which way
  // content is browsed (the horizontal keys follow it).
  const { contentBrowsingDirection, deskControlsPosition } = useStore(settingsState, {
    keys: ["contentBrowsingDirection", "deskControlsPosition"],
  })
  const rightToLeft = isRightToLeftBrowsing(contentBrowsingDirection)
  const posture = useDeskPosture()
  const {
    activeContent,
    articleListErrorCategory,
    articleListError,
    articleListUpdatedAt,
    infoFrom,
    isArticleListReady,
  } = useStore(contentState, {
    keys: [
      "activeContent",
      "articleListErrorCategory",
      "articleListError",
      "articleListUpdatedAt",
      "infoFrom",
      "isArticleListReady",
    ],
  })
  const entries = useStore(filteredEntriesState)
  const { aside, hidden } = useStore(notNewsProjectionState)
  const standsOut = useStore(standsOutState)
  const categories = useStore(visibleCategoriesState)
  const unreadTotal = useStore(unreadTotalState)
  const showCounts = useStore(showCountsState)
  const { handleToggleStarred } = useEntryActions()

  const [sessionIds, setSessionIds] = useState(null)
  const openId = activeContent?.id
  const { anchor, followedId, setPlace } = useCatchUpPlace({
    isBesideStory: isBesideReader,
    openId,
  })
  const [turn, setTurn] = useState({ direction: "none", count: 0 })
  const [undoTurn, setUndoTurn] = useState(null)
  const [toast, setToast] = useState(null)
  const [announcement, setAnnouncement] = useState("")
  const [sheetEntryId, setSheetEntryId] = useState(null)
  const [stageRef, stageSize] = useMeasuredSize()
  const summarizeRef = useRef(null)
  const nextRef = useRef(null)
  const deskToggleRef = useRef(null)
  const pendingFocusRef = useRef(null)
  const endScrollTopRef = useRef(0)
  const turnKeyRef = useRef(0)

  // Every story seen this session, so a read story keeps its place after the list was fetched
  // again without it.
  const [knownEntries, setKnownEntries] = useState(() => new Map())
  const [knownSource, setKnownSource] = useState(null)
  if (entries.length > 0 && knownSource !== entries) {
    setKnownSource(entries)
    setKnownEntries((previous) => {
      let changed = false
      for (const entry of entries) {
        if (previous.get(entry.id) !== entry) {
          changed = true
          break
        }
      }
      if (!changed) {
        return previous
      }
      const next = new Map(previous)
      for (const entry of entries) {
        next.set(entry.id, entry)
      }
      return next
    })
  }
  const entriesById = useMemo(() => new Map(entries.map((entry) => [entry.id, entry])), [entries])
  const entryOf = useCallback(
    (id) => entriesById.get(id) ?? knownEntries.get(id) ?? null,
    [entriesById, knownEntries],
  )

  // A story that went to the row at the end since (or is hidden now) has no page.
  const shownIds = useMemo(() => {
    const gone = new Set([...aside, ...hidden].map(({ entry }) => entry.id))
    return sessionIds && gone.size > 0 ? sessionIds.filter((id) => !gone.has(id)) : sessionIds
  }, [aside, hidden, sessionIds])

  // The list Content fetched becomes the session (refreshes only add to it).
  const isLoaded = infoFrom === "morning" && isArticleListReady && !articleListError
  const [loadedSource, setLoadedSource] = useState({ entries: null, updatedAt: null })
  if (isLoaded && loadedSource.entries !== entries) {
    setLoadedSource({ entries, updatedAt: articleListUpdatedAt })
    const loaded = entries.filter((entry) => entry.status === "unread").map((entry) => entry.id)
    setSessionIds((current) => mergeSessionIds(current ?? [], loaded))
    if (shownIds?.length === 0 && loadedSource.updatedAt === articleListUpdatedAt) {
      // Nothing was loaded: the reader took a story back from the row, and stays beside it.
      setPlace(END)
    }
  }

  // Desk mode: on a real horizontal fold, or by the remembered toggle in landscape. The open book
  // (a vertical fold) shows two pages as a spread instead, or one beside an open story.
  const spread = isBesideReader ? null : (posture.spread ?? null)
  const deskMode = resolveDeskMode({ ...posture, preferred: prefersDesk })
  const showDeskToggle = canOfferDeskToggle(posture)

  const layout = useMemo(
    () =>
      computePageLayout({
        width: spread ? stageSize.width * 2 + spread.hingeWidth : stageSize.width,
        height: stageSize.height,
        posture: {
          desk: Boolean(deskMode),
          portrait: isBesideReader || posture.height > posture.width,
          spread: spread ? { hingeWidth: spread.hingeWidth } : null,
        },
      }),
    [deskMode, isBesideReader, posture.height, posture.width, spread, stageSize],
  )
  const { pagesPerView } = layout

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [String(category.id), category])),
    [categories],
  )
  const pages = useMemo(() => {
    if (!shownIds) {
      return []
    }
    const stories = shownIds
      .map((id) => entryOf(id))
      .filter(Boolean)
      .map((entry) => ({
        id: entry.id,
        sectionId: String(entry.feed?.category?.id ?? 0),
        hasImage: Boolean(entry.coverSource),
        isNews: standsOut(entry),
      }))
    return buildMagazinePages(stories, {
      sectionOrder: categories.map((category) => String(category.id)),
      slotsPerPage: layout.slots,
    })
  }, [categories, entryOf, layout.slots, shownIds, standsOut])

  const sectionName = useCallback(
    (sectionId) => {
      const page = pages.find((candidate) => candidate.sectionId === sectionId)
      const category =
        categoryById.get(sectionId) ?? (page ? entryOf(page.ids[0])?.feed?.category : null)
      return category ? formatCategoryDisplayName(category) : polyglot.t("morning_edition.all")
    },
    [categoryById, entryOf, pages, polyglot],
  )

  const followedIndex = followedId === undefined ? -1 : findPageOf(pages, followedId)
  let index = 0
  if (followedIndex !== -1) {
    index = followedIndex
  } else if (anchor === END) {
    index = pages.length
  } else if (anchor) {
    index = Math.max(0, findPageOf(pages, anchor.id))
  }
  const isEnd = index >= pages.length
  const currentPage = isEnd ? null : pages[index]
  let status = "pages"
  if (shownIds === null) {
    status = "loading"
  } else if (pages.length === 0) {
    status = shownIds.length === 0 ? "empty" : "loading"
  } else if (isEnd) {
    status = "caught-up"
  }
  const isReading = status === "pages"

  const sheetEntry = sheetEntryId === null ? null : entryOf(sheetEntryId)
  const tally = useMemo(() => {
    const stories = (shownIds ?? []).map((id) => entryOf(id)).filter(Boolean)
    return {
      read: stories.filter((entry) => entry.status === "read").length,
      saved: stories.filter((entry) => entry.starred).length,
    }
  }, [entryOf, shownIds])

  const pageLabel = useCallback(
    (pageIndex) =>
      polyglot.t("morning_edition.page_label", {
        page: pageIndex + 1,
        total: pages.length,
        section: sectionName(pages[pageIndex].sectionId),
      }),
    [pages, polyglot, sectionName],
  )
  const pageIndicator = useCallback(
    (pageIndex) =>
      polyglot.t("morning_edition.page_indicator", {
        section: sectionName(pages[pageIndex].sectionId),
        page: pageIndex + 1,
        total: pages.length,
      }),
    [pages, polyglot, sectionName],
  )

  const anchorFor = useCallback(
    (pageIndex) => (pageIndex >= pages.length ? END : { id: pages[pageIndex].ids[0] }),
    [pages],
  )

  const announceArrival = useCallback(
    (pageIndex, suffix = "") => {
      const where =
        pageIndex >= pages.length
          ? `${polyglot.t("morning_edition.caught_up_title")}.`
          : `${pageLabel(pageIndex)}.`
      setAnnouncement(suffix ? `${where} ${suffix}` : where)
    },
    [pageLabel, pages.length, polyglot],
  )

  const goTo = useCallback(
    (pageIndex, direction) => {
      endScrollTopRef.current = 0
      setPlace(anchorFor(pageIndex))
      setTurn((current) => ({ direction, count: current.count + 1 }))
      setSheetEntryId(null)
    },
    [anchorFor, setPlace],
  )

  const next = useCallback(() => {
    if (!isReading || isCovered) {
      return
    }
    const target = Math.min(pages.length, index + pagesPerView)
    // Catch up is a read-through mode: a forward turn marks what was left behind (undo restores
    // it), whatever markReadBy says for the lists. See docs/design/morning-edition.md.
    const ids = selectTurnMarkIds(pages, { entryOf, fromIndex: index, pagesPerView })
    goTo(target, "forward")
    if (ids.length === 0) {
      announceArrival(target)
      return
    }
    turnKeyRef.current += 1
    const key = turnKeyRef.current
    const message = polyglot.t("morning_edition.marked_read", { smart_count: ids.length })
    updateEntriesStatusOptimistically(
      ids.map((id) => entryOf(id)),
      "read",
      () => {
        // Miniflux refused: the stories are unread again (rolled back), so there is nothing to
        // undo. The reader stays on the page they turned to.
        setUndoTurn((current) => (current?.key === key ? null : current))
        setToast((current) => (current?.key === key ? null : current))
        Message.error(polyglot.t("morning_edition.mark_read_error"))
      },
    )
    setUndoTurn({ key, ids, anchor: anchorFor(index) })
    setToast({ key, message })
    announceArrival(target, `${message}.`)
  }, [
    anchorFor,
    announceArrival,
    entryOf,
    goTo,
    index,
    isCovered,
    isReading,
    pages,
    pagesPerView,
    polyglot,
  ])

  const previous = useCallback(() => {
    if (isCovered || index === 0 || pages.length === 0) {
      return
    }
    const target = Math.max(0, index - pagesPerView)
    goTo(target, "back")
    announceArrival(target)
  }, [announceArrival, goTo, index, isCovered, pages.length, pagesPerView])

  const undo = useCallback(() => {
    if (!undoTurn || isCovered) {
      return
    }
    const restore = undoTurn.ids
      .map((id) => entryOf(id))
      .filter((entry) => entry?.status === "read")
    updateEntriesStatusOptimistically(restore, "unread", () =>
      Message.error(polyglot.t("actions.mark_as_unread_error")),
    )
    setPlace(undoTurn.anchor)
    setTurn((current) => ({ direction: "back", count: current.count + 1 }))
    setUndoTurn(null)
    setToast(null)
    const restored = polyglot.t("morning_edition.restored", { smart_count: undoTurn.ids.length })
    announceArrival(Math.max(0, findPageOf(pages, undoTurn.anchor.id)), `${restored}.`)
  }, [announceArrival, entryOf, isCovered, pages, polyglot, setPlace, undoTurn])

  const open = useCallback(
    (entry) => {
      setSheetEntryId(null)
      if (isCovered || entry.id === openId) {
        return
      }
      const fresh = entryOf(entry.id) ?? entry
      if (fresh.status === "unread") {
        updateEntriesStatusOptimistically([fresh], "read", () =>
          Message.error(polyglot.t("actions.mark_as_read_error")),
        )
      }
      handleEntryClick({ ...fresh, status: "read" })
    },
    [entryOf, handleEntryClick, isCovered, openId, polyglot],
  )

  const toggleStar = useCallback(
    (entry) => handleToggleStarred(entryOf(entry.id) ?? entry),
    [entryOf, handleToggleStarred],
  )
  const summarize = useCallback((entry) => setSheetEntryId(entry.id), [])
  const summarizeLead = useCallback(() => {
    if (currentPage) {
      setSheetEntryId(currentPage.leadId)
    }
  }, [currentPage])

  const storyHandlers = useMemo(
    () => ({ open, summarize, toggleStar }),
    [open, summarize, toggleStar],
  )
  const pageHandlers = useMemo(
    () => ({ previous, next, undo, summarize: summarizeLead }),
    [next, previous, summarizeLead, undo],
  )

  // Accelerator keys, ahead of the app's list hotkeys (which would move through a list).
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (
        event.defaultPrevented ||
        contentState.get().activeContent ||
        sheetEntryId !== null ||
        event.target.closest?.(EDITABLE_TARGET) ||
        event.target.closest?.("[role='dialog']")
      ) {
        return
      }
      const action = keyToAction(event, contentBrowsingDirection)
      if (!action || (action === "summarize" && !currentPage)) {
        return
      }
      pageHandlers[action]()
      event.preventDefault()
      event.stopPropagation()
    }
    globalThis.addEventListener("keydown", handleKeyDown, { capture: true })
    return () => globalThis.removeEventListener("keydown", handleKeyDown, { capture: true })
  }, [contentBrowsingDirection, currentPage, pageHandlers, sheetEntryId])

  // A tap right after a flick that turns the page is a tap (see `claimSidewaysTouches`).
  const stageClaimRef = useSidewaysTouchClaim({ canClaim: canClaimStageTouch, ref: stageRef })
  const rightStageClaimRef = useSidewaysTouchClaim({ canClaim: canClaimStageTouch })
  const swipeHandlers = usePageSwipe({ contentBrowsingDirection, next, previous })

  const dismissToast = useCallback(() => setToast(null), [])
  const getEndScrollTop = useCallback(() => endScrollTopRef.current, [])
  const keepEndScrollTop = useCallback((top) => {
    endScrollTopRef.current = top
  }, [])

  const folders = useMemo(() => {
    const sectionIds = [...new Set(pages.map((page) => page.sectionId))]
    return [
      { id: ALL_SECTIONS, name: polyglot.t("morning_edition.all"), count: unreadTotal },
      ...sectionIds.map((sectionId) => ({
        id: sectionId,
        name: sectionName(sectionId),
        count: categoryById.get(sectionId)?.unreadCount ?? 0,
      })),
    ]
  }, [categoryById, pages, polyglot, sectionName, unreadTotal])
  const selectedSection = currentPage?.sectionId ?? ALL_SECTIONS

  const jumpToSection = useCallback(
    (sectionId) => {
      const target = sectionId === ALL_SECTIONS ? 0 : findSectionStart(pages, sectionId)
      if (target < 0 || pages.length === 0 || target === index) {
        return
      }
      goTo(target, target < index ? "back" : "forward")
      announceArrival(target)
    },
    [announceArrival, goTo, index, pages],
  )

  const Heading = isDesktop ? "h2" : "h1"
  const isDesk =
    Boolean(deskMode) && !isBesideReader && !isCovered && (isReading || status === "loading")
  const isSpread = Boolean(spread) && !isDesk && !isCovered

  const toggleDesk = useCallback(() => {
    pendingFocusRef.current = prefersDesk ? "toggle" : "next"
    setMorningDeskMode(!prefersDesk)
  }, [prefersDesk])

  useEffect(() => {
    const pending = pendingFocusRef.current
    if (!pending) {
      return
    }
    pendingFocusRef.current = null
    const target = pending === "next" && isDesk ? nextRef.current : deskToggleRef.current
    target?.focus()
  }, [isDesk])

  const deskToggle = showDeskToggle && (
    <button
      ref={deskToggleRef}
      aria-label={polyglot.t("morning_edition.desk_mode")}
      aria-pressed={prefersDesk}
      className="morning-desk-toggle"
      title={polyglot.t("morning_edition.desk_mode")}
      type="button"
      onClick={toggleDesk}
    >
      <IconLaptop aria-hidden="true" />
    </button>
  )

  const renderPage = (pageIndex, side) => (
    <MagazinePage
      entryOf={entryOf}
      handlers={storyHandlers}
      label={pageLabel(pageIndex)}
      layout={layout}
      openId={isBesideReader ? openId : undefined}
      page={pages[pageIndex]}
      polyglot={polyglot}
      side={side}
    />
  )

  const notice = isLoaded ? <SkippedNotice /> : null
  let stageContent
  if (articleListError && status === "loading") {
    stageContent = (
      <div className="morning-state" role="alert">
        <p>{polyglot.t(listErrorMessage(articleListErrorCategory))}</p>
        <button className="morning-state-button" type="button" onClick={() => retryArticleList()}>
          {polyglot.t("actions.retry")}
        </button>
      </div>
    )
  } else if (status === "loading") {
    stageContent = (
      <div aria-busy="true" className="morning-state" role="status">
        <p>{polyglot.t("morning_edition.loading")}</p>
      </div>
    )
  } else if (status === "empty" || status === "caught-up") {
    stageContent = (
      <CaughtUpPage
        empty={status === "empty"}
        getScrollTop={getEndScrollTop}
        polyglot={polyglot}
        tally={tally}
        onDone={() => navigate("/")}
        onOpen={open}
        onOpenLater={() => navigate("/starred")}
        onRowUsed={dismissToast}
        onScrolled={keepEndScrollTop}
      />
    )
  } else {
    stageContent = renderPage(index, isSpread ? "left" : "single")
  }

  // The end stays the same page when a story taken back from the row adds one before it.
  const turnKey = `${isEnd ? END : index}:${turn.count}`
  const chosenTurn = prefersReducedMotion ? "fade" : turn.direction
  const turnDirection = followedIndex === -1 ? chosenTurn : "none"
  const stage = (
    <div ref={stageClaimRef} className="mag-stage" {...swipeHandlers}>
      <div key={turnKey} className="mag-turn" data-turn={turnDirection}>
        {stageContent}
      </div>
    </div>
  )

  // The footer's two turn buttons. In RTL browsing the horizontal direction swaps (like the app's
  // reader bar): the left button turns forward and the right button turns back. Each side keeps its
  // arrow icon; the label always names the action.
  const leftTurnAction = rightToLeft ? "next" : "previous"
  const rightTurnAction = rightToLeft ? "previous" : "next"
  const turnButton = (action, side) => {
    const isNext = action === "next"
    const label = polyglot.t(isNext ? "morning_edition.next_page" : "morning_edition.previous_page")
    return (
      <button
        aria-label={label}
        className={isNext ? "mag-turn-button mag-turn-button--next" : "mag-turn-button"}
        disabled={isNext ? !isReading : index === 0 || pages.length === 0}
        title={label}
        type="button"
        onClick={isNext ? next : previous}
      >
        {side === "left" ? <IconLeft aria-hidden="true" /> : <IconRight aria-hidden="true" />}
      </button>
    )
  }
  const indicator = (pageIndex) => (
    <p className="mag-page-indicator" data-testid="magazine-indicator">
      {isReading && pageIndex < pages.length ? pageIndicator(pageIndex) : ""}
    </p>
  )
  const undoToast = (
    <UndoToast
      message={toast?.message ?? null}
      polyglot={polyglot}
      toastKey={toast?.key}
      onDismiss={dismissToast}
      onUndo={undo}
    />
  )
  // The undo toast takes the indicator's place in the footer while it shows, so it never covers
  // a story.
  const footerCentre = (pageIndex) => (toast ? undoToast : indicator(pageIndex))
  const footer = (
    <nav aria-label={polyglot.t("morning_edition.pages")} className="mag-footer">
      {turnButton(leftTurnAction, "left")}
      {footerCentre(index)}
      {turnButton(rightTurnAction, "right")}
    </nav>
  )

  const progressRatio = pages.length > 0 ? Math.min(1, index / pages.length) : 0
  const announcer = (
    <p aria-live="polite" className="a11y-visually-hidden" data-testid="morning-announcer">
      {announcement}
    </p>
  )
  const summarySheet = (
    <SummarySheet
      entry={sheetEntry}
      returnFocusRef={summarizeRef}
      onClose={() => setSheetEntryId(null)}
      onRead={() => sheetEntry && open(sheetEntry)}
      onRightPage={isSpread && isStoryOnPage(pages[index + 1], sheetEntryId)}
      onLater={
        sheetEntry && !sheetEntry.starred
          ? () => {
              toggleStar(sheetEntry)
              setSheetEntryId(null)
            }
          : undefined
      }
    />
  )
  const sectionProps = {
    folders,
    polyglot,
    selected: selectedSection,
    onSelect: jumpToSection,
  }
  const title = (
    <Heading className="morning-title" id="morning-edition-title">
      {polyglot.t("morning_edition.title")}
    </Heading>
  )
  const dateline = showCounts && unreadTotal > 0 && (
    <p className="morning-dateline">
      {polyglot.t("morning_edition.new_count", { smart_count: unreadTotal })}
    </p>
  )

  if (isDesk) {
    const foldStyle =
      deskMode === "fold"
        ? {
            "--me-desk-top": `${posture.fold.topHeight}px`,
            "--me-desk-hinge": `${posture.fold.hingeHeight}px`,
          }
        : undefined
    // A layer over the whole window (the app shell's rail would otherwise cross the hinge), so it
    // lives at the document root, outside the shell's stacking contexts.
    return createPortal(
      <section
        aria-labelledby="morning-edition-title"
        className="morning-edition morning-edition--desk"
        data-controls={isDeskSwapped(deskControlsPosition) ? "top" : "bottom"}
        data-desk={deskMode}
        style={foldStyle}
      >
        <div className="morning-desk-top">
          <header className="morning-desk-header">
            {notice}
            <Heading className="morning-desk-title" id="morning-edition-title">
              {polyglot.t("morning_edition.title")}
            </Heading>
            <FolderPill {...sectionProps} />
            {deskToggle}
          </header>
          {stage}
        </div>
        {deskMode === "fold" && <div aria-hidden="true" className="morning-desk-hinge" />}
        <div className="morning-desk-deck" data-testid="morning-deck">
          <div className="morning-desk-toast-slot">{undoToast}</div>
          {isReading && (
            <MorningDeck
              canGoBack={index > 0}
              canGoForward={isReading}
              canUndo={Boolean(undoTurn)}
              handlers={pageHandlers}
              nextRef={nextRef}
              polyglot={polyglot}
              rightToLeft={rightToLeft}
              summarizeRef={summarizeRef}
            />
          )}
          <div className="morning-desk-footer">
            <div className="morning-desk-progress">
              {indicator(index)}
              <div aria-hidden="true" className="morning-desk-progress-bar">
                <span style={{ transform: `scaleX(${progressRatio})` }} />
              </div>
            </div>
            <p className="morning-desk-provenance">
              <IconThunderbolt aria-hidden="true" />
              {polyglot.t("morning_edition.summary_provenance")}
            </p>
          </div>
        </div>
        {announcer}
        {summarySheet}
      </section>,
      document.body,
    )
  }

  if (isSpread) {
    // The open book: one page per segment, nothing under the hinge, two pages per turn.
    let rightContent = null
    if (isReading && index + 1 < pages.length) {
      rightContent = renderPage(index + 1, "right")
    } else if (isReading) {
      rightContent = <p className="mag-colophon">{polyglot.t("morning_edition.last_page")}</p>
    }
    return createPortal(
      <section
        aria-labelledby="morning-edition-title"
        className="morning-edition morning-edition--spread"
        style={{
          "--mag-spread-left": `${spread.leftWidth}px`,
          "--mag-spread-hinge": `${spread.hingeWidth}px`,
        }}
      >
        <header className="morning-header mag-spread-header">
          <button
            aria-label={polyglot.t("reader_chrome.back")}
            className="mag-turn-button"
            type="button"
            onClick={() =>
              globalThis.history.state?.idx > 0 ? navigate(-1) : navigate("/", { replace: true })
            }
          >
            <IconLeft aria-hidden="true" />
          </button>
          <div className="morning-heading">
            {title}
            {dateline}
            {notice}
          </div>
          <FolderPill {...sectionProps} />
        </header>
        <div className="mag-spread-chips">
          <FolderChips {...sectionProps} />
        </div>
        {stage}
        <nav
          aria-label={polyglot.t("morning_edition.pages")}
          className="mag-footer mag-footer--left"
        >
          {turnButton(leftTurnAction, "left")}
          {footerCentre(index)}
        </nav>
        <div aria-hidden="true" className="mag-spread-hinge" />
        <div ref={rightStageClaimRef} className="mag-stage mag-stage--right" {...swipeHandlers}>
          <div key={turnKey} className="mag-turn" data-turn={turnDirection}>
            {rightContent}
          </div>
        </div>
        <nav
          aria-label={polyglot.t("morning_edition.pages")}
          className="mag-footer mag-footer--right"
        >
          {indicator(index + 1)}
          {turnButton(rightTurnAction, "right")}
        </nav>
        {announcer}
        {summarySheet}
      </section>,
      document.body,
    )
  }

  return (
    <section
      aria-labelledby="morning-edition-title"
      className={classNames("morning-edition", { "morning-edition--beside": isBesideReader })}
    >
      <header className="morning-header">
        <div className="morning-heading">
          {title}
          {dateline}
          {notice}
        </div>
        <FolderPill {...sectionProps} />
        {deskToggle}
      </header>
      <FolderChips {...sectionProps} />
      <div aria-hidden="true" className="morning-progress-bar">
        <span style={{ transform: `scaleX(${progressRatio})` }} />
      </div>
      {stage}
      {status !== "empty" && footer}
      {announcer}
      {summarySheet}
    </section>
  )
}

export default MorningEdition

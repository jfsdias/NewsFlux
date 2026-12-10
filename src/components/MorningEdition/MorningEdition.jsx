import { Message } from "@arco-design/web-react"
import { IconThunderbolt } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import dayjs from "dayjs"
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router"

import CaughtUpCard from "./CaughtUpCard"
import { FolderChips, FolderPill } from "./FolderChipRow"
import IconLaptop from "./IconLaptop"
import MorningActionBar from "./MorningActionBar"
import MorningDeck from "./MorningDeck"
import StoryCard from "./StoryCard"
import SummarySheet from "./SummarySheet"
import UndoToast from "./UndoToast"

import useDeskPosture from "@/hooks/useDeskPosture"
import useEntryActions, { updateEntriesStatusOptimistically } from "@/hooks/useEntryActions"
import { polyglotState } from "@/hooks/useLanguage"
import { prefersReducedMotionState } from "@/hooks/useScreenWidth"
import useWindowClass from "@/hooks/useWindowClass"
import { contentState, filteredEntriesState } from "@/store/contentState"
import { unreadTotalState, visibleCategoriesState } from "@/store/dataState"
import {
  MORNING_ALL_FOLDERS,
  morningDeskModeState,
  morningFolderState,
  setMorningDeskMode,
  setMorningFolder,
} from "@/store/morningEditionState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { canOfferDeskToggle, resolveDeskMode } from "@/utils/desk-posture"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import {
  createQueueState,
  MORNING_DECISIONS,
  queueReducer,
  selectCurrentId,
  selectLastDecision,
  selectProgress,
  selectQueueStatus,
  selectTally,
} from "@/utils/morning-queue"

import "./morning-edition.css"

const EDITABLE_TARGET = "input, select, textarea, [contenteditable]:not([contenteditable='false'])"

// Keys are accelerators for the action bar. Enter and O open; on a focused control Enter keeps
// its own meaning.
const keyToAction = (event) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if ((event.metaKey || event.ctrlKey) && key === "z") {
    return "undo"
  }
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return null
  }
  switch (key) {
    case "ArrowLeft":
    case "j": {
      return "skip"
    }
    case "ArrowRight":
    case "l": {
      return "later"
    }
    case "o": {
      return "open"
    }
    case "Enter": {
      return event.target.closest?.("button, a, [role='button']") ? null : "open"
    }
    case "s": {
      return "summarize"
    }
    case "z": {
      return "undo"
    }
    default: {
      return null
    }
  }
}

/**
 * Catch up (formerly Morning Edition): unread stories, oldest first, one card at a time, at any
 * hour.
 * Rendered by Content as its list (see pages/Morning), so Open uses the app's reader and the
 * decisions use the same entry mutations as every list, keeping counts consistent everywhere.
 */
const MorningEdition = ({ handleEntryClick, retryArticleList }) => {
  const { polyglot } = useStore(polyglotState)
  const navigate = useNavigate()
  const { isDesktop } = useWindowClass()
  const prefersReducedMotion = useStore(prefersReducedMotionState)
  const folder = useStore(morningFolderState)
  const prefersDesk = useStore(morningDeskModeState)
  const posture = useDeskPosture()
  const categoryId = folder === MORNING_ALL_FOLDERS ? "" : folder
  const { activeContent, articleListError, infoFrom, infoId, isArticleListReady } = useStore(
    contentState,
    { keys: ["activeContent", "articleListError", "infoFrom", "infoId", "isArticleListReady"] },
  )
  const entries = useStore(filteredEntriesState)
  const categories = useStore(visibleCategoriesState)
  const unreadTotal = useStore(unreadTotalState)
  const { handleToggleStarred } = useEntryActions()

  const [queue, dispatch] = useReducer(queueReducer, undefined, createQueueState)
  const [toast, setToast] = useState(null)
  const [announcement, setAnnouncement] = useState("")
  const [sheetEntryId, setSheetEntryId] = useState(null)
  const [enterFrom, setEnterFrom] = useState("fade")
  const summarizeRef = useRef(null)
  const openRef = useRef(null)
  const deskToggleRef = useRef(null)
  // After the toggle is pressed, where focus should land once the layout has switched.
  const pendingFocusRef = useRef(null)
  // What each decision changed in Miniflux, so undo reverts exactly that.
  const effectsRef = useRef(new Map())
  const entriesById = useMemo(() => new Map(entries.map((entry) => [entry.id, entry])), [entries])
  // Every story seen this session, so a decided story can still come back on undo after the list
  // was fetched again without it.
  const [knownEntries, setKnownEntries] = useState(() => new Map())
  const [knownSource, setKnownSource] = useState(null)
  if (knownSource !== entries) {
    setKnownSource(entries)
    setKnownEntries((previous) => {
      const next = new Map(previous)
      for (const entry of entries) {
        next.set(entry.id, entry)
      }
      return next
    })
  }
  const findEntry = useCallback(
    (id) => entriesById.get(id) ?? knownEntries.get(id) ?? null,
    [entriesById, knownEntries],
  )

  // The list Content fetched for this folder becomes the queue (refreshes only add to it).
  const isScopeLoaded =
    infoFrom === "morning" && String(infoId ?? "") === categoryId && isArticleListReady
  useEffect(() => {
    if (!isScopeLoaded || articleListError) {
      return
    }
    dispatch({
      type: "load",
      scopeKey: folder,
      ids: entries.filter((entry) => entry.status === "unread").map((entry) => entry.id),
    })
  }, [articleListError, entries, folder, isScopeLoaded])

  // A remembered folder that no longer exists falls back to All.
  useEffect(() => {
    if (
      folder !== MORNING_ALL_FOLDERS &&
      categories.length > 0 &&
      !categories.some((category) => String(category.id) === folder)
    ) {
      setMorningFolder(MORNING_ALL_FOLDERS)
    }
  }, [categories, folder])

  const folders = useMemo(
    () => [
      {
        id: MORNING_ALL_FOLDERS,
        name: polyglot.t("morning_edition.all"),
        count: unreadTotal,
      },
      ...categories
        .filter((category) => category.unreadCount > 0 || String(category.id) === folder)
        .map((category) => ({
          id: String(category.id),
          name: formatCategoryDisplayName(category),
          count: category.unreadCount,
        })),
    ],
    [categories, folder, polyglot, unreadTotal],
  )

  // Until this folder's list has loaded into the queue, whatever the queue holds is another scope.
  const isStale = queue.scopeKey !== folder
  const status = isStale ? "loading" : selectQueueStatus(queue)
  const currentId = isStale ? null : selectCurrentId(queue)
  const currentEntry = currentId === null ? null : findEntry(currentId)
  const progress = selectProgress(queue)
  const tally = selectTally(queue)
  const sheetEntry = sheetEntryId === null ? null : findEntry(sheetEntryId)

  const titleOf = useCallback(
    (entry) => getEntryDisplayTitle(entry?.title, polyglot.t("article_card.untitled_article")),
    [polyglot],
  )

  const reportMutationError = useCallback(
    (key) => () => Message.error(polyglot.t(`actions.${key}`)),
    [polyglot],
  )

  const markRead = useCallback(
    (entry) => {
      const fresh = findEntry(entry.id) ?? entry
      if (fresh.status !== "unread") {
        return false
      }
      updateEntriesStatusOptimistically([fresh], "read", reportMutationError("mark_as_read_error"))
      return true
    },
    [findEntry, reportMutationError],
  )

  const decide = useCallback(
    (decision) => {
      if (!currentEntry || activeContent) {
        return
      }
      const entry = currentEntry
      const title = titleOf(entry)
      const effects = { starred: false, read: false }
      if (decision === MORNING_DECISIONS.LATER && !entry.starred) {
        handleToggleStarred(entry)
        effects.starred = true
      }
      effects.read = markRead(entry)
      effectsRef.current.set(entry.id, effects)
      dispatch({ type: "decide", id: entry.id, decision })
      setSheetEntryId(null)

      if (decision === MORNING_DECISIONS.OPEN) {
        setToast(null)
        setEnterFrom("fade")
        setAnnouncement(polyglot.t("morning_edition.opened", { title }))
        handleEntryClick({ ...(findEntry(entry.id) ?? entry), status: "read" })
        return
      }
      const message = polyglot.t(
        decision === MORNING_DECISIONS.SKIP ? "morning_edition.skipped" : "morning_edition.saved",
        { title },
      )
      setEnterFrom(decision === MORNING_DECISIONS.SKIP ? "right" : "left")
      setToast({ key: `${entry.id}:${decision}`, message })
      setAnnouncement(message)
    },
    [
      activeContent,
      currentEntry,
      findEntry,
      handleEntryClick,
      handleToggleStarred,
      markRead,
      polyglot,
      titleOf,
    ],
  )

  const undo = useCallback(() => {
    const last = selectLastDecision(queue)
    if (!last || activeContent) {
      return
    }
    const effects = effectsRef.current.get(last.id)
    const entry = findEntry(last.id)
    if (entry && effects?.starred && entry.starred) {
      handleToggleStarred(entry)
    }
    const fresh = findEntry(last.id)
    if (fresh && effects?.read && fresh.status === "read") {
      updateEntriesStatusOptimistically(
        [fresh],
        "unread",
        reportMutationError("mark_as_unread_error"),
      )
    }
    effectsRef.current.delete(last.id)
    dispatch({ type: "undo" })
    setToast(null)
    setEnterFrom("fade")
    setAnnouncement(polyglot.t("morning_edition.restored", { title: titleOf(entry) }))
  }, [activeContent, findEntry, handleToggleStarred, polyglot, queue, reportMutationError, titleOf])

  const handlers = useMemo(
    () => ({
      skip: () => decide(MORNING_DECISIONS.SKIP),
      later: () => decide(MORNING_DECISIONS.LATER),
      open: () => decide(MORNING_DECISIONS.OPEN),
      summarize: () => {
        if (currentEntry) {
          setSheetEntryId(currentEntry.id)
        }
      },
    }),
    [currentEntry, decide],
  )

  // Accelerator keys, ahead of the app's list hotkeys (which would move through the list).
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
      const action = keyToAction(event)
      if (!action) {
        return
      }
      if (action === "undo") {
        undo()
      } else if (currentEntry) {
        handlers[action]()
      } else {
        return
      }
      event.preventDefault()
      event.stopPropagation()
    }
    globalThis.addEventListener("keydown", handleKeyDown, { capture: true })
    return () => globalThis.removeEventListener("keydown", handleKeyDown, { capture: true })
  }, [currentEntry, handlers, sheetEntryId, undo])

  const dismissToast = useCallback(() => setToast(null), [])
  const handleSelectFolder = useCallback(
    (nextFolder) => {
      if (nextFolder === folder) {
        return
      }
      setToast(null)
      setSheetEntryId(null)
      setMorningFolder(nextFolder)
    },
    [folder],
  )

  const Heading = isDesktop ? "h2" : "h1"
  const isDeciding = status === "deciding" && Boolean(currentEntry)
  const progressRatio = progress.total > 0 ? progress.decided / progress.total : 0
  const folderName =
    folders.find((candidate) => candidate.id === folder)?.name ?? polyglot.t("morning_edition.all")

  // Desk mode: on a real horizontal fold, or by the remembered toggle in landscape. It is for
  // deciding, so it steps aside for the reader, the caught-up card and load states.
  const deskMode = resolveDeskMode({ ...posture, preferred: prefersDesk })
  const showDeskToggle = canOfferDeskToggle(posture)
  const isDesk = Boolean(deskMode) && !activeContent && (isDeciding || status === "loading")

  const toggleDesk = useCallback(() => {
    pendingFocusRef.current = prefersDesk ? "toggle" : "open"
    setMorningDeskMode(!prefersDesk)
  }, [prefersDesk])

  useEffect(() => {
    const pending = pendingFocusRef.current
    if (!pending) {
      return
    }
    pendingFocusRef.current = null
    const target = pending === "open" && isDesk ? openRef.current : deskToggleRef.current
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

  let stage
  if (articleListError && status === "loading") {
    stage = (
      <div className="morning-state" role="alert">
        <p>{polyglot.t("morning_edition.load_error")}</p>
        <button className="morning-state-button" type="button" onClick={() => retryArticleList()}>
          {polyglot.t("actions.retry")}
        </button>
      </div>
    )
  } else if (status === "loading" || (status === "deciding" && !currentEntry)) {
    stage = (
      <div aria-busy="true" className="morning-state" role="status">
        <p>{polyglot.t("morning_edition.loading")}</p>
      </div>
    )
  } else if (status === "empty" || status === "caught-up") {
    stage = (
      <CaughtUpCard
        empty={status === "empty"}
        polyglot={polyglot}
        tally={tally}
        onDone={() => navigate("/")}
        onOpenLater={() => navigate("/starred")}
      />
    )
  } else {
    stage = (
      <StoryCard
        key={currentEntry.id}
        enterFrom={enterFrom}
        entry={currentEntry}
        polyglot={polyglot}
        prefersReducedMotion={prefersReducedMotion}
        onLater={handlers.later}
        onOpen={handlers.open}
        onSkip={handlers.skip}
        onSummarize={handlers.summarize}
      />
    )
  }

  const progressLabel = polyglot.t("morning_edition.progress_label", {
    index: progress.position,
    total: progress.total,
  })
  const progressText = polyglot.t("morning_edition.progress", {
    index: progress.position,
    total: progress.total,
  })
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
      onLater={handlers.later}
      onRead={handlers.open}
    />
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
        data-desk={deskMode}
        style={foldStyle}
      >
        <div className="morning-desk-top">
          <header className="morning-desk-header">
            <Heading className="morning-desk-title" id="morning-edition-title">
              {polyglot.t("morning_edition.title")}
              <span className="morning-desk-folder"> · {folderName}</span>
            </Heading>
            {deskToggle}
          </header>
          <div className="morning-stage">{stage}</div>
        </div>
        {deskMode === "fold" && <div aria-hidden="true" className="morning-desk-hinge" />}
        <div className="morning-desk-deck" data-testid="morning-deck">
          <div className="morning-desk-toast-slot">{undoToast}</div>
          {isDeciding && (
            <MorningDeck
              handlers={handlers}
              openRef={openRef}
              polyglot={polyglot}
              summarizeRef={summarizeRef}
            />
          )}
          <div className="morning-desk-footer">
            <div className="morning-desk-progress">
              <p>
                {isDeciding && (
                  <span aria-label={progressLabel} data-testid="morning-progress">
                    {progressText}
                  </span>
                )}
                <span className="morning-desk-progress-folder"> · {folderName}</span>
              </p>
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

  return (
    <section aria-labelledby="morning-edition-title" className="morning-edition">
      <header className="morning-header">
        <div className="morning-heading">
          <Heading className="morning-title" id="morning-edition-title">
            {polyglot.t("morning_edition.title")}
          </Heading>
          {progress.total > 0 && (
            <p className="morning-dateline">
              {dayjs().format("dddd")} ·{" "}
              {polyglot.t("morning_edition.new_overnight", { smart_count: progress.total })}
            </p>
          )}
        </div>
        <FolderPill
          folders={folders}
          polyglot={polyglot}
          selected={folder}
          onSelect={handleSelectFolder}
        />
        {deskToggle}
        {isDeciding && (
          <p aria-label={progressLabel} className="morning-progress" data-testid="morning-progress">
            {progressText}
          </p>
        )}
      </header>
      <FolderChips
        folders={folders}
        polyglot={polyglot}
        selected={folder}
        onSelect={handleSelectFolder}
      />
      <div aria-hidden="true" className="morning-progress-bar">
        <span style={{ transform: `scaleX(${progressRatio})` }} />
      </div>
      <div className="morning-stage">{stage}</div>
      {isDeciding && (
        <MorningActionBar handlers={handlers} polyglot={polyglot} summarizeRef={summarizeRef} />
      )}
      {undoToast}
      {announcer}
      {summarySheet}
    </section>
  )
}

export default MorningEdition

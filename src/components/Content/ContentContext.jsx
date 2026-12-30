import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { createContext, useCallback, useEffect, useMemo, useRef } from "react"
import { useLocation, useNavigate } from "react-router"

import { updateEntriesStatusOptimistically } from "@/hooks/useEntryActions"
import { polyglotState } from "@/hooks/useLanguage"
import { contentState, setActiveContent } from "@/store/contentState"
import { settingsState } from "@/store/settingsState"
import { cardIdOf } from "@/store/storyCopiesState"
import { isStepBeingUndone } from "@/utils/back-closes-layer"
import openWithStoryTransition from "@/utils/story-transition"
import handleUnavailableEntry from "@/utils/unavailable-entry"
import { buildEntryDetailPath, extractBasePath, isEntryDetailPath } from "@/utils/url"

const Context = createContext()

const scheduleAfterNextPaint = (callback) => {
  if (typeof globalThis.requestAnimationFrame === "function") {
    globalThis.requestAnimationFrame(() => globalThis.setTimeout(callback, 0))
  } else {
    globalThis.setTimeout(callback, 0)
  }
}

export const ContextProvider = ({ children }) => {
  const { polyglot } = useStore(polyglotState)
  const { markReadBy } = useStore(settingsState, { keys: ["markReadBy"] })

  const entryDetailRef = useRef(null)
  const entryListRef = useRef(null)
  const navigate = useNavigate()
  const location = useLocation()

  const restoreEntryListFocus = useCallback((entryId) => {
    scheduleAfterNextPaint(() => {
      const entryList = entryListRef.current
      const numericEntryId = cardIdOf(Number(entryId))
      const entryElement = Number.isFinite(numericEntryId)
        ? [...(entryList?.el?.querySelectorAll("[data-entry-id]") ?? [])].find(
            (element) => Number(element.dataset.entryId) === numericEntryId,
          )
        : null
      const focusTarget = entryElement ?? entryList?.contentWrapperEl
      focusTarget?.focus({ preventScroll: true })
    })
  }, [])

  const closeActiveContent = useCallback(() => {
    const activeEntryId = contentState.get().activeContent?.id
    // One of the list's own buttons, beside the story on an open book, takes the focus to its place in
    // the rail (useListActionHost).
    const isInListTools = document.activeElement?.closest(".list-dock-tools")
    setActiveContent(null)

    const currentPath = location.pathname

    if (isEntryDetailPath(currentPath)) {
      navigate(location.state?.returnTo ?? extractBasePath(currentPath))
    }
    if (!isInListTools) {
      restoreEntryListFocus(activeEntryId)
    }
  }, [location.pathname, location.state, navigate, restoreEntryListFocus])

  // Back in the same instant as the tap that opened a story: React never renders the story's route,
  // so nothing that follows the route closes the reader, and it would stay over the list.
  useEffect(() => {
    const closeSkippedEntry = () => {
      if (isStepBeingUndone()) {
        return
      }
      scheduleAfterNextPaint(() => {
        const skippedEntryId = contentState.get().activeContent?.id
        if (skippedEntryId !== undefined && !isEntryDetailPath(globalThis.location.pathname)) {
          setActiveContent(null)
          restoreEntryListFocus(skippedEntryId)
        }
      })
    }
    globalThis.addEventListener("popstate", closeSkippedEntry)
    return () => globalThis.removeEventListener("popstate", closeSkippedEntry)
  }, [restoreEntryListFocus])

  const handleEntryUnavailable = useCallback(
    (error, isCurrentRequest) =>
      handleUnavailableEntry({
        pathname: location.pathname,
        returnTo: location.state?.returnTo,
        error,
        isCurrentRequest,
        clearActiveContent: () => setActiveContent(null),
        navigate,
        notify: () => Message.warning(polyglot.t("content.entry_unavailable")),
      }),
    [location.pathname, location.state, navigate, polyglot],
  )

  const handleEntryClick = useCallback(
    (entry, { basePath: requestedBasePath } = {}) => {
      const shouldAutoMarkAsRead = markReadBy === "view"
      const updatedEntry = shouldAutoMarkAsRead ? { ...entry, status: "read" } : { ...entry }

      if (shouldAutoMarkAsRead && entry.status === "unread") {
        void updateEntriesStatusOptimistically([entry], "read", () => {
          Message.error(polyglot.t("content.mark_as_read_error"))
        })
      }

      const currentPath = location.pathname
      const basePath = requestedBasePath ?? extractBasePath(currentPath)
      const entryDetailPath = buildEntryDetailPath(basePath, entry.id)

      const openEntry = (options) => {
        setActiveContent(updatedEntry)
        navigate(entryDetailPath, options)
        scheduleAfterNextPaint(() => {
          const articleContent = entryDetailRef.current
          if (articleContent) {
            const contentWrapper = articleContent.querySelector(
              ".simplebar-content-wrapper, .scroll-container",
            )
            contentWrapper?.scroll({ top: 0 })
            articleContent.focus()
          }
        })
      }

      // From one story to the next there is no card to grow from; the classic reader has no hero.
      if (isEntryDetailPath(currentPath) || !settingsState.get().immersiveReader) {
        openEntry()
      } else {
        openWithStoryTransition(entry.id, openEntry)
      }
    },
    [polyglot, markReadBy, location.pathname, navigate],
  )

  const value = useMemo(
    () => ({
      entryDetailRef,
      entryListRef,
      handleEntryClick,
      handleEntryUnavailable,
      restoreEntryListFocus,
      setActiveContent,
      closeActiveContent,
    }),
    [handleEntryClick, handleEntryUnavailable, restoreEntryListFocus, closeActiveContent],
  )

  return <Context.Provider value={value}>{children}</Context.Provider>
}

export const ContentContext = Context

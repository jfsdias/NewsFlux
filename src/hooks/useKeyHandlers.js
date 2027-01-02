import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useRef } from "react"
import { useNavigate } from "react-router"

import { handleOpenLinkExternally } from "./useEntryActions"
import { polyglotState } from "./useLanguage"
import { openSettingsTab } from "./useModalToggle"
import usePhotoSlider from "./usePhotoSlider"
import useScreenWidth from "./useScreenWidth"

import useContentContext from "@/hooks/useContentContext"
import { authState } from "@/store/authState"
import { contentState, setActiveContent } from "@/store/contentState"
import { visibleCategoriesState } from "@/store/dataState"
import {
  activeEntryIndexState,
  nextContentState,
  prevContentState,
  visibleEntriesState,
} from "@/store/feedTriageState"
import { getDefaultSettings, settingsState } from "@/store/settingsState"
import { isAiSummariesTabAvailable } from "@/utils/ai-summaries-tab"
import { ANIMATION_DURATION_MS } from "@/utils/constants"
import { getPreferredScrollBehavior } from "@/utils/dom"
import buildArticleImageModel from "@/utils/images"
import {
  getEntryIdFromFocusTarget,
  resolveListKeyboardStep,
} from "@/utils/list-keyboard-navigation"
import findAdjacentItem from "@/utils/navigation"
import { isSettingsTabAvailable, SETTINGS_TAB_KEYS } from "@/utils/settings-navigation"

const withActiveContent =
  (fn) =>
  (...args) => {
    const { activeContent } = contentState.get()
    if (activeContent) {
      return fn(activeContent, ...args)
    }
  }

const findAdjacentUnreadEntry = (currentIndex, direction, entries) => {
  const isSearchingBackward = direction === "prev"
  const searchRange = isSearchingBackward
    ? entries.slice(0, currentIndex).toReversed()
    : entries.slice(currentIndex + 1)

  return searchRange.find((entry) => entry.status === "unread")
}

const SCROLL_STEP_LINES_SINGLE = 8
const SCROLL_STEP_LINES_REPEAT = 2
const LINE_HEIGHT_CACHE_TTL_MS = 2000
const FALLBACK_LINE_HEIGHT_RATIO = 1.8
const FALLBACK_BASE_FONT_SIZE_PX = 16

let cachedLineHeight = /** @type {number | null} */ (null)
let cachedLineHeightTimestamp = 0

// Support SimpleBar wrapper on desktop as well as native scroll containers
const getArticleScrollElement = (entryDetailRef) => {
  const articleContainer = entryDetailRef.current
  if (!articleContainer) {
    return null
  }
  return (
    articleContainer.querySelector(".simplebar-content-wrapper") ||
    articleContainer.querySelector("[data-native-scroll='true']") ||
    articleContainer.querySelector(".scroll-container")
  )
}

const getArticleLineHeight = (entryDetailRef) => {
  const now = performance.now()
  // Cache lineHeight to prevent layout thrashing on frequent key presses
  if (cachedLineHeight && now - cachedLineHeightTimestamp < LINE_HEIGHT_CACHE_TTL_MS) {
    return cachedLineHeight
  }

  const articleContainer = entryDetailRef.current
  const articleBody = articleContainer?.querySelector(".article-body")
  if (articleBody) {
    const computedStyle = globalThis.getComputedStyle(articleBody)
    const lineHeight = Number.parseFloat(computedStyle.lineHeight)
    if (Number.isFinite(lineHeight) && lineHeight > 0) {
      cachedLineHeight = lineHeight
      cachedLineHeightTimestamp = now
      return lineHeight
    }
  }

  const fontSize = settingsState.get().fontSize ?? getDefaultSettings().fontSize
  const rootSize =
    Number.parseFloat(getComputedStyle(document.documentElement).fontSize) ||
    FALLBACK_BASE_FONT_SIZE_PX
  const fallbackLineHeight = fontSize * rootSize * FALLBACK_LINE_HEIGHT_RATIO
  cachedLineHeight = fallbackLineHeight
  cachedLineHeightTimestamp = now
  return fallbackLineHeight
}

const scrollArticle = (direction, entryDetailRef, isRepeating) => {
  const scrollElement = getArticleScrollElement(entryDetailRef)
  if (!scrollElement) {
    return false
  }

  const lineHeight = getArticleLineHeight(entryDetailRef)
  const lines = isRepeating ? SCROLL_STEP_LINES_REPEAT : SCROLL_STEP_LINES_SINGLE
  const step = Math.round(lineHeight * lines)
  const topDelta = direction === "down" ? step : -step

  scrollElement.scrollBy({
    top: topDelta,
    // Use "auto" during rapid key repeat to avoid browser animation cancellation stutter
    behavior: isRepeating ? "auto" : getPreferredScrollBehavior(),
  })
  return true
}

/**
 * @param {{ readerNavigation?: {
 *   navigateToNextArticle: () => void,
 *   navigateToPreviousArticle: () => void,
 *   navigateToNextUnreadArticle: () => void,
 *   navigateToPreviousUnreadArticle: () => void,
 * } }} [params]
 */
const useKeyHandlers = ({ readerNavigation } = {}) => {
  const { polyglot } = useStore(polyglotState)
  const auth = useStore(authState)
  const { isBelowMedium } = useScreenWidth()
  const navigate = useNavigate()

  const { entryDetailRef, entryListRef, handleEntryClick, closeActiveContent } = useContentContext()
  const lastFocusedListEntryRef = useRef(
    /** @type {{ scopeKey: string | null, entryId: string | number | null }} */ ({
      scopeKey: null,
      entryId: null,
    }),
  )

  const moveListFocus = (direction, { unreadOnly = false } = {}) => {
    const listRoot = entryListRef.current?.el
    if (!listRoot) {
      return false
    }

    const { articleListRevision, infoFrom, infoId } = contentState.get()
    const scopeKey = `${infoFrom ?? ""}:${infoId ?? ""}:${articleListRevision}`
    const browsingDirection = settingsState.get().contentBrowsingDirection
    const activeEl = document.activeElement
    const activeEntryId = listRoot.contains(activeEl) ? getEntryIdFromFocusTarget(activeEl) : null

    if (typeof entryListRef.current.focusEntryById === "function") {
      const entries = visibleEntriesState.get()
      const scrollEl = entryListRef.current.getScrollElement?.()
      const canReuseStoredFocus =
        !activeEl || activeEl === document.body || activeEl === scrollEl || activeEl === listRoot
      const currentId =
        activeEntryId ??
        (canReuseStoredFocus && lastFocusedListEntryRef.current.scopeKey === scopeKey
          ? lastFocusedListEntryRef.current.entryId
          : null)

      const { item } = resolveListKeyboardStep({
        items: entries,
        currentId,
        direction,
        browsingDirection,
        predicate: unreadOnly ? (entry) => entry.status === "unread" : undefined,
      })
      if (!item) {
        return false
      }

      lastFocusedListEntryRef.current = { scopeKey, entryId: item.id }
      return Boolean(entryListRef.current.focusEntryById(item.id))
    }

    const items = [...listRoot.querySelectorAll("a.article-entry[data-entry-id]")]
      .filter((element) => !element.closest("[inert], [hidden], [aria-hidden='true']"))
      .map((element) => ({
        id: element.dataset.entryId,
        element,
        unread: element.classList.contains("unread"),
      }))
    const { item } = resolveListKeyboardStep({
      items,
      currentId: activeEntryId,
      direction,
      browsingDirection,
      predicate: unreadOnly ? (entry) => entry.unread : undefined,
    })
    if (!item) {
      return false
    }

    item.element.scrollIntoView({ behavior: getPreferredScrollBehavior(), block: "nearest" })
    item.element.focus({ preventScroll: true })
    return true
  }

  const scrollSelectedCardIntoView = () => {
    if (entryListRef.current) {
      const selectedCard = entryListRef.current.el.querySelector(".article-entry.selected")
      if (selectedCard) {
        selectedCard.scrollIntoView({
          behavior: getPreferredScrollBehavior(),
          block: "center",
        })
      }
    }
  }

  const {
    isPhotoSliderVisible,
    openPhotoSlider: showPhotoSlider,
    requestPhotoSliderClose,
  } = usePhotoSlider()

  const withPhotoSliderCheck =
    (fn) =>
    (...args) => {
      if (isPhotoSliderVisible) {
        return
      }
      return fn(...args)
    }

  const exitDetailView = withActiveContent(withPhotoSliderCheck(closeActiveContent))

  // eslint-disable-next-line react-hooks/refs
  const legacyNavigateToPreviousArticle = withPhotoSliderCheck(() => {
    const previousContent = prevContentState.get()
    if (previousContent) {
      handleEntryClick(previousContent)
      setTimeout(() => scrollSelectedCardIntoView(), ANIMATION_DURATION_MS)
    } else {
      Message.info(polyglot.t("actions.no_previous_article"))
    }
  })

  // eslint-disable-next-line react-hooks/refs
  const legacyNavigateToNextArticle = withPhotoSliderCheck(() => {
    const nextContent = nextContentState.get()
    if (nextContent) {
      handleEntryClick(nextContent)
      setTimeout(() => scrollSelectedCardIntoView(), ANIMATION_DURATION_MS)
    } else {
      Message.info(polyglot.t("actions.no_next_article"))
    }
  })

  // eslint-disable-next-line react-hooks/refs
  const legacyNavigateToAdjacentUnreadArticle = withPhotoSliderCheck((direction) => {
    const adjacentUnreadEntry = findAdjacentUnreadEntry(
      activeEntryIndexState.get(),
      direction,
      visibleEntriesState.get(),
    )
    if (adjacentUnreadEntry) {
      handleEntryClick(adjacentUnreadEntry)
      setTimeout(scrollSelectedCardIntoView, ANIMATION_DURATION_MS)
    } else if (direction === "prev") {
      Message.info(polyglot.t("actions.no_previous_unread_article"))
    } else {
      Message.info(polyglot.t("actions.no_next_unread_article"))
    }
  })

  const navigateToPreviousArticle = () => {
    if (isPhotoSliderVisible) {
      return
    }
    if (!contentState.get().activeContent) {
      return moveListFocus("prev")
    }
    return readerNavigation
      ? readerNavigation.navigateToPreviousArticle()
      : legacyNavigateToPreviousArticle()
  }
  const navigateToNextArticle = () => {
    if (isPhotoSliderVisible) {
      return
    }
    if (!contentState.get().activeContent) {
      return moveListFocus("next")
    }
    return readerNavigation
      ? readerNavigation.navigateToNextArticle()
      : legacyNavigateToNextArticle()
  }
  const navigateToAdjacentUnreadArticle = (direction) => {
    if (isPhotoSliderVisible) {
      return
    }
    if (!contentState.get().activeContent) {
      return moveListFocus(direction, { unreadOnly: true })
    }
    if (readerNavigation) {
      return direction === "prev"
        ? readerNavigation.navigateToPreviousUnreadArticle()
        : readerNavigation.navigateToNextUnreadArticle()
    }
    return legacyNavigateToAdjacentUnreadArticle(direction)
  }

  const navigateToPreviousUnreadArticle = () => navigateToAdjacentUnreadArticle("prev")
  const navigateToNextUnreadArticle = () => navigateToAdjacentUnreadArticle("next")

  const navigateToAdjacentCategory = withPhotoSliderCheck((direction) => {
    const { infoFrom, infoId } = contentState.get()
    if (infoFrom !== "category") {
      return
    }

    const categories = visibleCategoriesState.get()
    const currentIndex = categories.findIndex((category) => category.id === Number(infoId))
    const adjacentCategory = findAdjacentItem(categories, currentIndex, direction)

    if (adjacentCategory) {
      navigate(`/category/${adjacentCategory.id}`)
      setActiveContent(null)
    } else if (direction === "prev") {
      Message.info(polyglot.t("actions.no_previous_category"))
    } else {
      Message.info(polyglot.t("actions.no_next_category"))
    }
  })

  const navigateToPreviousCategory = () => navigateToAdjacentCategory("prev")
  const navigateToNextCategory = () => navigateToAdjacentCategory("next")

  const openLinkExternally = withActiveContent(handleOpenLinkExternally)

  const fetchOriginalArticle = withActiveContent((_activeContent, handleFetchContent) => {
    handleFetchContent()
  })

  const saveToThirdPartyServices = withActiveContent(
    (activeContent, handleSaveToThirdPartyServices) => {
      handleSaveToThirdPartyServices(activeContent)
    },
  )

  const showHotkeysSettings = () => {
    if (
      !isSettingsTabAvailable(
        SETTINGS_TAB_KEYS.HOTKEYS,
        isBelowMedium,
        isAiSummariesTabAvailable(auth),
      )
    ) {
      Message.info(polyglot.t("settings.hotkeys_desktop_only"))
      return
    }

    openSettingsTab(SETTINGS_TAB_KEYS.HOTKEYS)
  }

  const toggleReadStatus = withActiveContent((activeContent, handleUpdateEntry) => {
    handleUpdateEntry(activeContent)
  })

  const toggleStarStatus = withActiveContent((activeContent, handleStarEntry) => {
    handleStarEntry(activeContent)
  })

  const openPhotoSlider = withActiveContent((activeContent) => {
    if (isPhotoSliderVisible) {
      requestPhotoSliderClose()
      return
    }

    const { imageSlides } = buildArticleImageModel(
      activeContent.content,
      activeContent.attachments?.items,
    )
    if (imageSlides.length === 0) {
      return
    }

    showPhotoSlider(0)
  })

  const scrollArticleDown = withActiveContent(
    withPhotoSliderCheck((_activeContent, isRepeating) =>
      scrollArticle("down", entryDetailRef, isRepeating),
    ),
  )

  const scrollArticleUp = withActiveContent(
    withPhotoSliderCheck((_activeContent, isRepeating) =>
      scrollArticle("up", entryDetailRef, isRepeating),
    ),
  )

  return {
    exitDetailView,
    fetchOriginalArticle,
    navigateToNextArticle,
    navigateToNextCategory,
    navigateToNextUnreadArticle,
    navigateToPreviousArticle,
    navigateToPreviousCategory,
    navigateToPreviousUnreadArticle,
    openLinkExternally,
    openPhotoSlider,
    saveToThirdPartyServices,
    scrollArticleDown,
    scrollArticleUp,
    showHotkeysSettings,
    toggleReadStatus,
    toggleStarStatus,
  }
}

export default useKeyHandlers

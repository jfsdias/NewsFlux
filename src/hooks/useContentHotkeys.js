import { useStore } from "@nanostores/react"
import { useMemo } from "react"
import { useHotkeys } from "react-hotkeys-hook"

import useEntryActions from "@/hooks/useEntryActions"
import useReaderCommands from "@/hooks/useReaderCommands"
import { duplicateHotkeysState, hotkeysState } from "@/store/hotkeysState"
import shouldDeferReaderEscape from "@/utils/reader-escape"

const SCROLL_HOTKEY_IGNORE_SELECTOR = [
  "a[href]",
  "audio[controls]",
  "button",
  "dialog",
  "input",
  "select",
  "summary",
  "textarea",
  "video[controls]",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='alertdialog']",
  "[role='button']",
  "[role='dialog']",
  "[role='link']",
].join(", ")

const SCROLL_HOTKEY_OPTIONS = {
  ignoreEventWhen: ({ target }) => Boolean(target?.closest?.(SCROLL_HOTKEY_IGNORE_SELECTOR)),
}

const ARTICLE_NAV_IGNORE_SELECTOR = [
  "dialog",
  "input",
  "select",
  "textarea",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='alertdialog']",
  "[role='combobox']",
  "[role='dialog']",
  "[role='listbox']",
  "[role='menu']",
  "[role='menubar']",
  "[role='menuitem']",
].join(", ")

const SPATIAL_NAV_IGNORE_SELECTOR = [
  ARTICLE_NAV_IGNORE_SELECTOR,
  "summary",
  "[role='radio']",
  "[role='radiogroup']",
  "[role='slider']",
  "[role='tab']",
  "[role='tablist']",
].join(", ")

const isRenderedDialog = (element) =>
  typeof element.checkVisibility === "function"
    ? element.checkVisibility()
    : element.getClientRects().length > 0

const ARTICLE_NAV_HOTKEY_OPTIONS = {
  ignoreEventWhen: (event) => {
    if (event.defaultPrevented) {
      return true
    }
    const { target } = event
    if (target?.closest?.(ARTICLE_NAV_IGNORE_SELECTOR)) {
      return true
    }
    if (
      (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
      target?.closest?.(SPATIAL_NAV_IGNORE_SELECTOR)
    ) {
      return true
    }
    // Closed Arco modals stay mounted with display:none, so only a visible dialog blocks navigation.
    return [
      ...document.querySelectorAll("[role='dialog'], [role='alertdialog'], dialog[open]"),
    ].some((element) => isRenderedDialog(element))
  },
}

const useContentHotkeys = ({ handleRefreshArticleList }) => {
  const duplicateHotkeys = useStore(duplicateHotkeysState)
  const hotkeys = useStore(hotkeysState)

  const filteredHotkeys = useMemo(() => {
    const duplicateHotkeySet = new Set(duplicateHotkeys)

    return Object.fromEntries(
      Object.entries(hotkeys).map(([action, keys]) => [
        action,
        keys.filter((key) => !duplicateHotkeySet.has(key)),
      ]),
    )
  }, [duplicateHotkeys, hotkeys])

  const {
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
  } = useReaderCommands()

  const {
    handleFetchContent,
    handleSaveToThirdPartyServices,
    handleToggleStarred,
    handleToggleStatus,
  } = useEntryActions()

  useHotkeys(filteredHotkeys.exitDetailView, exitDetailView, {
    eventListenerOptions: { capture: true },
    ignoreEventWhen: (event) => shouldDeferReaderEscape(event),
  })

  useHotkeys(filteredHotkeys.fetchOriginalArticle, () => fetchOriginalArticle(handleFetchContent))

  useHotkeys(
    filteredHotkeys.navigateToNextArticle,
    (event) => {
      if (navigateToNextArticle() === true) {
        event.preventDefault()
      }
    },
    ARTICLE_NAV_HOTKEY_OPTIONS,
  )

  useHotkeys(filteredHotkeys.navigateToNextCategory, () => navigateToNextCategory())

  useHotkeys(
    filteredHotkeys.navigateToNextUnreadArticle,
    (event) => {
      if (navigateToNextUnreadArticle() === true) {
        event.preventDefault()
      }
    },
    ARTICLE_NAV_HOTKEY_OPTIONS,
  )

  useHotkeys(
    filteredHotkeys.navigateToPreviousArticle,
    (event) => {
      if (navigateToPreviousArticle() === true) {
        event.preventDefault()
      }
    },
    ARTICLE_NAV_HOTKEY_OPTIONS,
  )

  useHotkeys(filteredHotkeys.navigateToPreviousCategory, () => navigateToPreviousCategory())

  useHotkeys(
    filteredHotkeys.navigateToPreviousUnreadArticle,
    (event) => {
      if (navigateToPreviousUnreadArticle() === true) {
        event.preventDefault()
      }
    },
    ARTICLE_NAV_HOTKEY_OPTIONS,
  )

  useHotkeys(filteredHotkeys.openLinkExternally, openLinkExternally)

  useHotkeys(filteredHotkeys.openPhotoSlider, openPhotoSlider)

  useHotkeys(filteredHotkeys.refreshArticleList, handleRefreshArticleList)

  useHotkeys(filteredHotkeys.saveToThirdPartyServices, () =>
    saveToThirdPartyServices(handleSaveToThirdPartyServices),
  )

  useHotkeys(
    filteredHotkeys.scrollArticleDown,
    (event) => {
      if (event.defaultPrevented || !scrollArticleDown(event.repeat)) {
        return
      }
      event.preventDefault()
    },
    SCROLL_HOTKEY_OPTIONS,
  )

  useHotkeys(
    filteredHotkeys.scrollArticleUp,
    (event) => {
      if (event.defaultPrevented || !scrollArticleUp(event.repeat)) {
        return
      }
      event.preventDefault()
    },
    SCROLL_HOTKEY_OPTIONS,
  )

  useHotkeys(filteredHotkeys.showHotkeysSettings, showHotkeysSettings, {
    useKey: true,
  })

  useHotkeys(filteredHotkeys.toggleReadStatus, () => toggleReadStatus(handleToggleStatus))

  useHotkeys(filteredHotkeys.toggleStarStatus, () => toggleStarStatus(handleToggleStarred))
}

export default useContentHotkeys

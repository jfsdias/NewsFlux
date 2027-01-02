import "@/arco-styles-settings"
import { IconClose, IconLeft, IconRight, IconSearch } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"

import TAB_CONTENT from "./SettingsTabContent"

import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import useSettingsPanes from "@/hooks/useSettingsPanes"
import useSettingsSearchContext from "@/hooks/useSettingsSearchContext"
import { authState } from "@/store/authState"
import { categoriesState } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import { isAiSummariesTabAvailable } from "@/utils/ai-summaries-tab"
import { isDiscoverBuildEnabled } from "@/utils/discover-api"
import {
  DEFAULT_SETTINGS_TAB,
  getVisibleSettingsTabs,
  groupSettingsTabs,
  resolveSettingsCompactPage,
  resolveSettingsTab,
  SETTINGS_TAB_KEYS,
} from "@/utils/settings-navigation"
import { ARTICLE_LIST_LAYOUT_OPTIONS, THEME_MODE_OPTIONS } from "@/utils/settings-options"
import { searchSettingsCatalog, waitForSettingTarget } from "@/utils/settings-search"

import "./SettingsTabs.css"

const optionLabel = (options, value, polyglot) => {
  const option = options.find((candidate) => candidate.value === value)
  return option ? polyglot.t(option.labelKey) : null
}

// Trailing current values on the page list. Only values that are already in memory.
const useCategoryValues = (polyglot) => {
  const { articleListLayout, themeMode } = useStore(settingsState, {
    keys: ["articleListLayout", "themeMode"],
  })
  const categories = useStore(categoriesState)

  return {
    [SETTINGS_TAB_KEYS.LISTS]: optionLabel(
      ARTICLE_LIST_LAYOUT_OPTIONS,
      articleListLayout,
      polyglot,
    ),
    [SETTINGS_TAB_KEYS.APPEARANCE]: optionLabel(THEME_MODE_OPTIONS, themeMode, polyglot),
    [SETTINGS_TAB_KEYS.CATEGORIES]: String(categories.length),
  }
}

/** "nearest", in the list's own scroller only: scrollIntoView would move the dialog and page too. */
const bringRowIntoView = (row) => {
  const scroller = row.closest(".settings-compact-scroll")
  const box = scroller.getBoundingClientRect()
  // The dialog may still be growing as it opens.
  const scale = box.height / scroller.offsetHeight || 1
  const { top, bottom } = row.getBoundingClientRect()
  scroller.scrollTop += (top < box.top ? top - box.top : Math.max(0, bottom - box.bottom)) / scale
}

// Settings: one drawing at every width. In one pane the list opens one page at a time; in two
// (the open book, from 820px up, and inside the desktop dialog) the list stays beside the open
// page, which starts on the first page when none is chosen yet.
const SettingsTabs = ({ activeTab, compactPage, onClose, onCompactPageChange, onTabChange }) => {
  const { polyglot } = useStore(polyglotState)
  const auth = useStore(authState)
  const { isBelowMedium } = useScreenWidth()
  const { bookPage, isPaged, isTwoPane } = useSettingsPanes()
  const values = useCategoryValues(polyglot)
  // The AI & Summaries page exists only with the AI build and a provisioned key.
  const aiSummariesAvailable = isAiSummariesTabAvailable(auth)
  const isControlled = compactPage !== undefined
  // Without a controller (compactPage undefined), keep local page state initialized from activeTab
  // so standalone hosts (such as test harnesses) still reach every page.
  const [localPage, setLocalPage] = useState(() =>
    resolveSettingsTab(activeTab, isBelowMedium, aiSummariesAvailable),
  )
  const [searchQuery, setSearchQuery] = useState("")
  const navId = useId()
  const pageTitleId = useId()
  const titleRef = useRef(/** @type {HTMLHeadingElement | null} */ (null))
  const rowRefs = useRef(/** @type {Map<string, HTMLButtonElement>} */ (new Map()))
  const placeRef = useRef(
    /** @type {{ row: Element, offset: number, gone: number } | null} */ (null),
  )
  const settledRef = useRef(
    /** @type {{ width: number | null, top: number | null }} */ ({ width: null, top: null }),
  )
  const scrollRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const panelRef = useRef(/** @type {HTMLElement | null} */ (null))
  const searchInputRef = useRef(/** @type {HTMLInputElement | null} */ (null))
  const pendingTargetRef = useRef(
    /** @type {{ tabKey: string, title: string, sectionTitle: string } | null} */ (null),
  )
  const stopWaitingRef = useRef(/** @type {() => void} */ (() => {}))
  const pressedRowRef = useRef(/** @type {string | null} */ (null))

  const page = isControlled ? compactPage : localPage
  const categories = getVisibleSettingsTabs(
    isBelowMedium,
    isDiscoverBuildEnabled(),
    aiSummariesAvailable,
  )
  const groups = groupSettingsTabs(categories)
  const settingsLabel = polyglot.t("sidebar.settings")
  // A page that is no longer available (the AI & Summaries page once the API key is gone)
  // resolves to the list; the effect below clears the stale selection through the controller.
  const resolvedPage = resolveSettingsCompactPage(
    page,
    isBelowMedium,
    isDiscoverBuildEnabled(),
    aiSummariesAvailable,
  )
  // Two panes never leave the second one empty.
  const shownPage = resolvedPage ?? (isTwoPane ? DEFAULT_SETTINGS_TAB : null)
  const activeCategory = categories.find(({ key }) => key === shownPage) ?? null
  const pageTitle = activeCategory ? polyglot.t(activeCategory.labelKey) : null
  const previousPageRef = useRef(resolvedPage)
  const wasTwoPaneRef = useRef(isTwoPane)

  const trimmedSearchQuery = searchQuery.trim()
  const hasSearchQuery = trimmedSearchQuery.length > 0
  const context = useSettingsSearchContext(
    trimmedSearchQuery,
    polyglot,
    isBelowMedium,
    aiSummariesAvailable,
  )
  const searchResults = searchSettingsCatalog({
    query: trimmedSearchQuery,
    polyglot,
    isBelowMedium,
    aiSummariesAvailable,
    context,
  })

  const handlePageChange = (nextPage) => {
    if (isControlled) {
      onCompactPageChange?.(nextPage)
    } else {
      setLocalPage(nextPage)
    }
    if (nextPage) {
      onTabChange?.(nextPage)
    }
  }

  // A page that stopped being available (AI & Summaries after the API key was removed) must
  // not stay selected: clear it, so the page list shows, restoring the key does not reopen
  // the page by itself, and Escape closes Settings in a single press.
  useEffect(() => {
    if (isControlled && page !== resolvedPage) {
      onCompactPageChange?.(resolvedPage)
    }
  }, [isControlled, onCompactPageChange, page, resolvedPage])

  const focusPendingTarget = () => {
    const pendingTarget = pendingTargetRef.current
    pendingTargetRef.current = null
    const frameId = globalThis.requestAnimationFrame(() => {
      stopWaitingRef.current = waitForSettingTarget(
        panelRef.current,
        pendingTarget,
        titleRef.current,
      )
    })
    stopWaitingRef.current = () => globalThis.cancelAnimationFrame(frameId)
  }

  useEffect(() => () => stopWaitingRef.current(), [])

  // Navigation moves focus: into a page it goes to the title (or matched setting from search), back
  // to the list it returns to the row that opened the page. In two panes the list stays, and so does
  // the focus on it.
  useEffect(() => {
    const previous = previousPageRef.current
    previousPageRef.current = resolvedPage
    if (previous === resolvedPage) {
      return
    }
    stopWaitingRef.current()
    scrollRef.current?.scrollTo({ top: 0 })
    if (resolvedPage && pendingTargetRef.current?.tabKey === resolvedPage) {
      focusPendingTarget()
      return
    }
    if (isTwoPane) {
      return
    }
    const target = resolvedPage
      ? titleRef.current
      : ((previous ? rowRefs.current.get(previous) : null) ?? titleRef.current)
    target?.focus({ preventScroll: true })
  }, [isTwoPane, resolvedPage])

  // The chosen row is in sight when the page was not chosen on it: Settings opened on that page, or
  // a search result led there.
  useLayoutEffect(() => {
    const row = rowRefs.current.get(shownPage)
    if (isTwoPane && row && pressedRowRef.current !== shownPage) {
      bringRowIntoView(row)
    }
    pressedRowRef.current = null
  }, [hasSearchQuery, isTwoPane, shownPage])

  // The setting at the top of what is being read, to find it again after a turn: how far below the
  // top it starts or, when it starts above, how much of it has gone by (its height changes with the
  // width). Only the reader moves it. The scrolls a turn causes, the browser's and the one below,
  // leave it alone, so turning back returns to the same place.
  const rememberPlace = () => {
    const scroller = scrollRef.current
    if (!scroller) {
      return
    }
    const { clientWidth, scrollTop } = scroller
    const settled = settledRef.current
    settled.width ??= clientWidth
    if (settled.width !== clientWidth) {
      settledRef.current = { width: clientWidth, top: scrollTop }
      return
    }
    if (settled.top !== null && Math.abs(settled.top - scrollTop) < 2) {
      return
    }
    settled.top = null
    const { top } = scroller.getBoundingClientRect()
    const row = [...scroller.querySelectorAll(".setting-row")].find(
      (node) => node.getBoundingClientRect().bottom > top,
    )
    if (!row || scrollTop <= 0) {
      placeRef.current = null
      return
    }
    const box = row.getBoundingClientRect()
    const offset = box.top - top
    placeRef.current = { row, offset, gone: offset < 0 ? -offset / box.height : 0 }
  }

  // A turn swaps the title and the back button. Where one of them had the focus, the title in place
  // takes it before the dialog's focus lock sends it to the page's first control, which would scroll
  // the page back to its top. The page then goes back to the setting it was at: its lines wrap
  // elsewhere now.
  useLayoutEffect(() => {
    const turned = wasTwoPaneRef.current !== isTwoPane
    wasTwoPaneRef.current = isTwoPane
    if (turned && document.activeElement === document.body) {
      titleRef.current?.focus({ preventScroll: true })
    }
    const scroller = scrollRef.current
    if (!turned || !scroller) {
      return
    }
    const place = placeRef.current
    if (place?.row.isConnected) {
      const box = place.row.getBoundingClientRect()
      const offset = place.gone > 0 ? -place.gone * box.height : place.offset
      scroller.scrollTop += box.top - scroller.getBoundingClientRect().top - offset
    }
    settledRef.current = { width: scroller.clientWidth, top: scroller.scrollTop }
  }, [isTwoPane])

  const handleSelectSearchResult = (result) => {
    pendingTargetRef.current = result
    if (!isTwoPane) {
      setSearchQuery("")
    }
    if (result.tabKey === resolvedPage) {
      stopWaitingRef.current()
      focusPendingTarget()
    } else {
      handlePageChange(result.tabKey)
    }
  }

  const Content = activeCategory ? TAB_CONTENT[activeCategory.key].Component : null

  const closeButton = (
    <button
      aria-label={polyglot.t("actions.close_dialog", { name: settingsLabel })}
      className="settings-compact-back"
      type="button"
      onClick={onClose}
    >
      <IconLeft aria-hidden="true" />
      <span>{polyglot.t("actions.close")}</span>
    </button>
  )

  const list = (
    <>
      <div className="settings-compact-search-wrap">
        <label className="settings-compact-search">
          <IconSearch aria-hidden="true" className="settings-compact-search-icon" />
          <input
            ref={searchInputRef}
            aria-label={polyglot.t("settings.search_label")}
            autoComplete="off"
            data-testid="settings-compact-search"
            placeholder={polyglot.t("settings.search_placeholder")}
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && searchQuery) {
                event.preventDefault()
                event.stopPropagation()
                setSearchQuery("")
              }
            }}
          />
          {searchQuery && (
            <button
              aria-label={polyglot.t("settings.search_clear")}
              className="settings-compact-search-clear"
              type="button"
              onClick={() => {
                setSearchQuery("")
                searchInputRef.current?.focus()
              }}
            >
              <IconClose aria-hidden="true" />
            </button>
          )}
        </label>
      </div>
      {hasSearchQuery ? (
        <section
          aria-label={polyglot.t("settings.search_results_label")}
          className="settings-compact-search-section"
        >
          <div className="settings-compact-search-status" role="status">
            {searchResults.length === 0
              ? polyglot.t("settings.search_no_results")
              : polyglot.t("settings.search_result_count", {
                  smart_count: searchResults.length,
                })}
          </div>
          {searchResults.length > 0 && (
            <ul className="settings-compact-list settings-compact-search-results">
              {searchResults.map((result) => (
                <li key={result.id}>
                  <button
                    className="settings-compact-nav-row settings-compact-search-row"
                    type="button"
                    onClick={() => handleSelectSearchResult(result)}
                  >
                    <span className="settings-compact-search-copy">
                      <span className="settings-compact-nav-label">{result.title}</span>
                      <span className="settings-compact-search-path">
                        {result.tabLabel} · {result.sectionTitle}
                      </span>
                    </span>
                    <IconRight aria-hidden="true" className="settings-compact-nav-chevron" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <nav aria-label={settingsLabel} className="settings-compact-nav">
          {groups.map((group, groupIndex) => {
            const headingId = `${navId}-group-${groupIndex}`
            return (
              <div key={group.labelKey} className="settings-compact-group">
                <h2 className="settings-compact-group-title" id={headingId}>
                  {polyglot.t(group.labelKey)}
                </h2>
                <ul aria-labelledby={headingId} className="settings-compact-list">
                  {group.tabs.map(({ key, labelKey }) => {
                    const { Icon } = TAB_CONTENT[key]
                    const value = isTwoPane ? null : values[key]

                    return (
                      <li key={key}>
                        <button
                          ref={(node) => {
                            if (node) {
                              rowRefs.current.set(key, node)
                            } else {
                              rowRefs.current.delete(key)
                            }
                          }}
                          aria-current={isTwoPane && key === shownPage ? "page" : undefined}
                          className="settings-compact-nav-row"
                          data-settings-tab-key={key}
                          type="button"
                          onClick={() => {
                            pressedRowRef.current = key === shownPage ? null : key
                            handlePageChange(key)
                          }}
                        >
                          <span aria-hidden="true" className="settings-compact-nav-icon">
                            <Icon />
                          </span>
                          <span className="settings-compact-nav-label">{polyglot.t(labelKey)}</span>
                          {value && <span className="settings-compact-nav-value">{value}</span>}
                          {!isTwoPane && (
                            <IconRight
                              aria-hidden="true"
                              className="settings-compact-nav-chevron"
                            />
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </nav>
      )}
    </>
  )

  const panel = Content && activeCategory && (
    <section
      ref={panelRef}
      aria-labelledby={isTwoPane ? pageTitleId : undefined}
      className="settings-compact-panel"
      data-settings-panel-key={activeCategory.key}
    >
      <Content />
    </section>
  )

  // One tree for one and two panes: turning the device keeps the page mounted, with what is typed,
  // focused and scrolled in it.
  return (
    <div
      data-settings-page={shownPage ?? "list"}
      className={classNames("settings-compact", {
        "settings-compact--two-pane": isTwoPane,
        "settings-compact--dialog": !isPaged,
      })}
      style={
        bookPage
          ? /** @type {import("react").CSSProperties} */ ({
              "--settings-list-width": `${bookPage.leftWidth}px`,
              "--settings-fold-gap": `${bookPage.rightLeft - bookPage.leftWidth}px`,
            })
          : undefined
      }
    >
      {(isTwoPane || !activeCategory) && (
        <div key="list" className="settings-compact-pane settings-compact-pane--list">
          {isPaged && <div className="settings-compact-bar">{closeButton}</div>}
          <div className="settings-compact-scroll">
            <h1
              ref={isTwoPane ? undefined : titleRef}
              className="settings-compact-title"
              tabIndex={isTwoPane ? undefined : -1}
            >
              {settingsLabel}
            </h1>
            {list}
          </div>
        </div>
      )}
      {activeCategory && (
        <div key="page" className="settings-compact-pane settings-compact-pane--page">
          <div className="settings-compact-bar">
            {isTwoPane ? (
              <h2
                ref={titleRef}
                className="settings-compact-page-title"
                id={pageTitleId}
                tabIndex={-1}
              >
                {pageTitle}
              </h2>
            ) : (
              <button
                aria-label={polyglot.t("settings.back_to", { name: settingsLabel })}
                className="settings-compact-back"
                type="button"
                onClick={() => handlePageChange(null)}
              >
                <IconLeft aria-hidden="true" />
                <span>{settingsLabel}</span>
              </button>
            )}
          </div>
          <div ref={scrollRef} className="settings-compact-scroll" onScroll={rememberPlace}>
            {!isTwoPane && (
              <h1 ref={titleRef} className="settings-compact-title" tabIndex={-1}>
                {pageTitle}
              </h1>
            )}
            {panel}
          </div>
        </div>
      )}
    </div>
  )
}

export default SettingsTabs

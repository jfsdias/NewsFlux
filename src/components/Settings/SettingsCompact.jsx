import { IconClose, IconLeft, IconRight, IconSearch } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useMemo, useRef, useState } from "react"

import TAB_CONTENT from "./SettingsTabContent"

import { polyglotState } from "@/hooks/useLanguage"
import { authState } from "@/store/authState"
import { categoriesState } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import { isAiSummariesTabAvailable } from "@/utils/ai-summaries-tab"
import { isDiscoverBuildEnabled } from "@/utils/discover-api"
import {
  getVisibleSettingsTabs,
  resolveSettingsCompactPage,
  SETTINGS_TAB_KEYS,
} from "@/utils/settings-navigation"
import { ARTICLE_LIST_LAYOUT_OPTIONS, THEME_MODE_OPTIONS } from "@/utils/settings-options"
import { focusSettingTarget, searchSettingsCatalog } from "@/utils/settings-search"

import "./SettingsCompact.css"

const optionLabel = (options, value, polyglot) => {
  const option = options.find((candidate) => candidate.value === value)
  return option ? polyglot.t(option.labelKey) : null
}

// Trailing current values on the category list. Only values that are already in memory.
const useCategoryValues = (polyglot) => {
  const { articleListLayout, themeMode } = useStore(settingsState, {
    keys: ["articleListLayout", "themeMode"],
  })
  const categories = useStore(categoriesState)

  return {
    [SETTINGS_TAB_KEYS.READING]: optionLabel(
      ARTICLE_LIST_LAYOUT_OPTIONS,
      articleListLayout,
      polyglot,
    ),
    [SETTINGS_TAB_KEYS.APPEARANCE]: optionLabel(THEME_MODE_OPTIONS, themeMode, polyglot),
    [SETTINGS_TAB_KEYS.CATEGORIES]: String(categories.length),
  }
}

// Settings on compact widths (R6): a list of categories, each opening a subpage with a back
// button and a large title. The same setting components render inside the subpage; only the
// presentation differs (see SettingsCompact.css).
const SettingsCompact = ({ page, onClose, onPageChange }) => {
  const { polyglot } = useStore(polyglotState)
  const auth = useStore(authState)
  const values = useCategoryValues(polyglot)
  const titleRef = useRef(null)
  const rowRefs = useRef(new Map())
  const previousPageRef = useRef(page)
  const scrollRef = useRef(null)
  const panelRef = useRef(null)
  const searchInputRef = useRef(null)
  const pendingTargetRef = useRef(null)
  const [searchQuery, setSearchQuery] = useState("")

  // The AI & Summaries page exists only with the AI build and a provisioned key.
  const aiSummariesAvailable = isAiSummariesTabAvailable(auth)
  const categories = getVisibleSettingsTabs(true, isDiscoverBuildEnabled(), aiSummariesAvailable)
  const settingsLabel = polyglot.t("sidebar.settings")
  // A page that is no longer available (the AI & Summaries page once the API key is gone)
  // resolves to the list; the effect below clears the stale selection through the controller.
  const resolvedPage = resolveSettingsCompactPage(
    page,
    true,
    isDiscoverBuildEnabled(),
    aiSummariesAvailable,
  )
  const activeCategory = categories.find(({ key }) => key === resolvedPage) ?? null
  const title = activeCategory ? polyglot.t(activeCategory.labelKey) : settingsLabel
  const trimmedSearchQuery = searchQuery.trim()
  const hasSearchQuery = trimmedSearchQuery.length > 0
  const searchResults = useMemo(
    () =>
      searchSettingsCatalog({
        query: trimmedSearchQuery,
        polyglot,
        isBelowMedium: true,
        aiSummariesAvailable: isAiSummariesTabAvailable(auth),
      }),
    [auth, polyglot, trimmedSearchQuery],
  )

  // A page that stopped being available (AI & Summaries after the API key was removed) must
  // not stay selected: clear it, so the category list shows, restoring the key does not reopen
  // the page by itself, and Escape closes Settings in a single press.
  useEffect(() => {
    if (page !== resolvedPage) {
      onPageChange(resolvedPage)
    }
  }, [page, resolvedPage, onPageChange])

  // Navigation moves focus: into a subpage it goes to the title (or matched setting from search),
  // back to the list it returns to the row that opened the subpage.
  useEffect(() => {
    const previous = previousPageRef.current
    previousPageRef.current = resolvedPage
    if (previous === resolvedPage) {
      return
    }
    scrollRef.current?.scrollTo({ top: 0 })
    if (resolvedPage && pendingTargetRef.current?.tabKey === resolvedPage) {
      const pendingTarget = pendingTargetRef.current
      pendingTargetRef.current = null
      const frameId = globalThis.requestAnimationFrame(() => {
        if (!focusSettingTarget(panelRef.current, pendingTarget)) {
          titleRef.current?.focus({ preventScroll: true })
        }
      })
      return () => globalThis.cancelAnimationFrame(frameId)
    }
    const target = resolvedPage
      ? titleRef.current
      : (rowRefs.current.get(previous) ?? titleRef.current)
    target?.focus({ preventScroll: true })
  }, [resolvedPage])

  const handleSelectSearchResult = (result) => {
    pendingTargetRef.current = result
    setSearchQuery("")
    onPageChange(result.tabKey)
  }

  const Content = activeCategory ? TAB_CONTENT[activeCategory.key].Component : null

  return (
    <div className="settings-compact" data-settings-page={resolvedPage ?? "list"}>
      <div className="settings-compact-bar">
        {activeCategory ? (
          <button
            aria-label={polyglot.t("settings.back_to", { name: settingsLabel })}
            className="settings-compact-back"
            type="button"
            onClick={() => onPageChange(null)}
          >
            <IconLeft aria-hidden="true" />
            <span>{settingsLabel}</span>
          </button>
        ) : (
          <button
            aria-label={polyglot.t("actions.close_dialog", { name: settingsLabel })}
            className="settings-compact-back"
            type="button"
            onClick={onClose}
          >
            <IconLeft aria-hidden="true" />
            <span>{polyglot.t("actions.close")}</span>
          </button>
        )}
      </div>
      <div ref={scrollRef} className="settings-compact-scroll">
        <h1 ref={titleRef} className="settings-compact-title" tabIndex={-1}>
          {title}
        </h1>
        {Content ? (
          <div
            ref={panelRef}
            className="settings-compact-panel"
            data-settings-panel-key={activeCategory.key}
          >
            <Content />
          </div>
        ) : (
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
              <ul aria-label={settingsLabel} className="settings-compact-list">
                {categories.map(({ key, labelKey }) => {
                  const { Icon } = TAB_CONTENT[key]
                  const value = values[key]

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
                        className="settings-compact-nav-row"
                        data-settings-tab-key={key}
                        type="button"
                        onClick={() => onPageChange(key)}
                      >
                        <span aria-hidden="true" className="settings-compact-nav-icon">
                          <Icon />
                        </span>
                        <span className="settings-compact-nav-label">{polyglot.t(labelKey)}</span>
                        {value && <span className="settings-compact-nav-value">{value}</span>}
                        <IconRight aria-hidden="true" className="settings-compact-nav-chevron" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default SettingsCompact

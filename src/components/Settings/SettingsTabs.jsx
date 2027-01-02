import "@/arco-styles-settings"
import { Tabs } from "@arco-design/web-react"
import { IconClose, IconSearch } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"

import SettingsCompact from "./SettingsCompact"
import TAB_CONTENT from "./SettingsTabContent"

import AdaptiveScrollArea from "@/components/ui/AdaptiveScrollArea"
import { polyglotState } from "@/hooks/useLanguage"
import useSettingsSearchContext from "@/hooks/useSettingsSearchContext"
import useScreenWidth from "@/hooks/useScreenWidth"
import useSettingsPanes from "@/hooks/useSettingsPanes"
import { authState } from "@/store/authState"
import { isAiSummariesTabAvailable } from "@/utils/ai-summaries-tab"
import { isDiscoverBuildEnabled } from "@/utils/discover-api"
import {
  getVisibleSettingsTabs,
  resolveSettingsTab,
  SETTINGS_TAB_KEYS,
} from "@/utils/settings-navigation"
import { focusSettingTarget, searchSettingsCatalog } from "@/utils/settings-search"

import "./SettingsTabs.css"

const CustomTabTitle = ({ Icon, tabKey, title }) => (
  <div
    data-settings-tab-key={tabKey}
    style={{
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
    }}
  >
    <Icon aria-hidden="true" style={{ fontSize: "20px" }} />
    <div className="custom-tab-title">{title}</div>
  </div>
)

const SettingsTabs = ({ activeTab, compactPage, onClose, onCompactPageChange, onTabChange }) => {
  const { polyglot } = useStore(polyglotState)
  const auth = useStore(authState)
  const { isBelowMedium } = useScreenWidth()
  const { bookPage, isPaged, isTwoPane } = useSettingsPanes()
  // The AI & Summaries tab exists only with the AI build and a provisioned key.
  const aiSummariesAvailable = isAiSummariesTabAvailable(auth)
  // Without a controller (compactPage undefined) the paged layout opens the page of the active
  // tab and keeps its own state, so hosts that only pass activeTab still reach every tab.
  const [localPage, setLocalPage] = useState(() =>
    resolveSettingsTab(activeTab, isBelowMedium, aiSummariesAvailable),
  )
  const [searchQuery, setSearchQuery] = useState("")
  const isCompactControlled = compactPage !== undefined
  const tabsRootRef = useRef(null)
  const focusedTabKeyRef = useRef(null)
  const searchInputRef = useRef(null)
  const pendingTargetRef = useRef(null)
  const visibleTabs = getVisibleSettingsTabs(
    isBelowMedium,
    isDiscoverBuildEnabled(),
    aiSummariesAvailable,
  )
  const resolvedActiveTab = resolveSettingsTab(activeTab, isBelowMedium, aiSummariesAvailable)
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

  useEffect(() => {
    const handleFocusIn = (event) => {
      const panel = event.target.closest?.("[data-settings-panel-key]")
      const tabTitle = event.target.closest?.("[data-settings-tab-key]")
      focusedTabKeyRef.current =
        panel?.dataset.settingsPanelKey ?? tabTitle?.dataset.settingsTabKey ?? null
    }

    document.addEventListener("focusin", handleFocusIn)
    return () => document.removeEventListener("focusin", handleFocusIn)
  }, [])

  useEffect(() => {
    // The paged layout answers for its own page: one it cannot show goes back to the list.
    if (isPaged || resolvedActiveTab === activeTab) {
      return
    }

    const shouldRestoreFocus = document.hasFocus() && focusedTabKeyRef.current === activeTab

    onTabChange(resolvedActiveTab)

    if (shouldRestoreFocus) {
      globalThis.requestAnimationFrame(() => {
        const tabTitle = tabsRootRef.current?.querySelector(
          `[data-settings-tab-key="${CSS.escape(resolvedActiveTab)}"]`,
        )
        tabTitle?.closest('[role="tab"]')?.focus()
      })
    }
  }, [activeTab, isPaged, onTabChange, resolvedActiveTab])

  useEffect(() => {
    if (hasSearchQuery || !pendingTargetRef.current) {
      return
    }
    if (pendingTargetRef.current.tabKey !== resolvedActiveTab) {
      return
    }
    const target = pendingTargetRef.current
    pendingTargetRef.current = null

    const timerId = globalThis.setTimeout(() => {
      const panel = tabsRootRef.current?.querySelector(
        `[data-settings-panel-key="${CSS.escape(resolvedActiveTab)}"]`,
      )
      focusSettingTarget(panel, target)
    }, 60)
    return () => globalThis.clearTimeout(timerId)
  }, [hasSearchQuery, resolvedActiveTab])

  const handleSelectSearchResult = (result) => {
    pendingTargetRef.current = result
    setSearchQuery("")
    if (result.tabKey !== resolvedActiveTab) {
      onTabChange(result.tabKey)
    }
  }

  if (isPaged) {
    return (
      <SettingsCompact
        bookFold={bookPage}
        isBelowMedium={isBelowMedium}
        isTwoPane={isTwoPane}
        page={isCompactControlled ? compactPage : localPage}
        onClose={onClose}
        onPageChange={isCompactControlled ? onCompactPageChange : setLocalPage}
      />
    )
  }

  return (
    <AdaptiveScrollArea className="settings-tabs-scroll">
      <div ref={tabsRootRef} className="settings-tabs-content">
        <div className="settings-search-bar">
          <label className="settings-search-field">
            <IconSearch aria-hidden="true" className="settings-search-icon" />
            <input
              ref={searchInputRef}
              aria-label={polyglot.t("settings.search_label")}
              autoComplete="off"
              data-testid="settings-search"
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
                className="settings-search-clear"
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

        {hasSearchQuery && (
          <section
            aria-label={polyglot.t("settings.search_results_label")}
            className="settings-search-results"
          >
            <div className="settings-search-status" role="status">
              {searchResults.length === 0
                ? polyglot.t("settings.search_no_results")
                : polyglot.t("settings.search_result_count", {
                    smart_count: searchResults.length,
                  })}
            </div>
            {searchResults.length > 0 && (
              <ul className="settings-search-results-list">
                {searchResults.map((result) => (
                  <li key={result.id}>
                    <button
                      className="settings-search-result"
                      type="button"
                      onClick={() => handleSelectSearchResult(result)}
                    >
                      <span className="settings-search-result-head">
                        <span className="settings-search-result-title">{result.title}</span>
                        <span className="settings-search-result-path">
                          {result.tabLabel} · {result.sectionTitle}
                        </span>
                      </span>
                      {result.description && (
                        <span className="settings-search-result-desc">{result.description}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <div hidden={hasSearchQuery}>
          <Tabs
            animation
            activeTab={resolvedActiveTab}
            className="custom-tabs"
            tabPosition="top"
            onChange={onTabChange}
          >
            {visibleTabs.map(({ key, labelKey }) => {
              const { Component, Icon } = TAB_CONTENT[key]

              return (
                <Tabs.TabPane
                  key={key}
                  title={<CustomTabTitle Icon={Icon} tabKey={key} title={polyglot.t(labelKey)} />}
                >
                  <div data-settings-panel-key={key}>
                    <Component />
                  </div>
                </Tabs.TabPane>
              )
            })}
          </Tabs>
        </div>
      </div>
    </AdaptiveScrollArea>
  )
}

export default SettingsTabs

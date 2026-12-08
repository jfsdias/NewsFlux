import { IconLeft, IconRight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useRef } from "react"

import TAB_CONTENT from "./SettingsTabContent"

import { polyglotState } from "@/hooks/useLanguage"
import { categoriesState } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import { getVisibleSettingsTabs, SETTINGS_TAB_KEYS } from "@/utils/settings-navigation"
import { ARTICLE_LIST_LAYOUT_OPTIONS, THEME_MODE_OPTIONS } from "@/utils/settings-options"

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
  const values = useCategoryValues(polyglot)
  const titleRef = useRef(null)
  const rowRefs = useRef(new Map())
  const previousPageRef = useRef(page)
  const scrollRef = useRef(null)

  const categories = getVisibleSettingsTabs(true)
  const settingsLabel = polyglot.t("sidebar.settings")
  const activeCategory = categories.find(({ key }) => key === page) ?? null
  const title = activeCategory ? polyglot.t(activeCategory.labelKey) : settingsLabel

  // Navigation moves focus: into a subpage it goes to the title, back to the list it returns to
  // the row that opened the subpage.
  useEffect(() => {
    const previous = previousPageRef.current
    previousPageRef.current = page
    if (previous === page) {
      return
    }
    scrollRef.current?.scrollTo({ top: 0 })
    const target = page ? titleRef.current : (rowRefs.current.get(previous) ?? titleRef.current)
    target?.focus({ preventScroll: true })
  }, [page])

  const Content = activeCategory ? TAB_CONTENT[activeCategory.key].Component : null

  return (
    <div className="settings-compact" data-settings-page={page ?? "list"}>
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
          <div className="settings-compact-panel" data-settings-panel-key={activeCategory.key}>
            <Content />
          </div>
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
      </div>
    </div>
  )
}

export default SettingsCompact

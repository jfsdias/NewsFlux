import { Radio } from "@arco-design/web-react"
import { IconAlignLeft, IconRecord, IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { memo } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { settingsState, updateSettings } from "@/store/settingsState"

const handleFilterChange = (value) => {
  updateSettings({ showStatus: value })
}

/**
 * Unread | All (| Starred) status filter. The "icons" variant is the footer control; the
 * "segmented" variant is the compact list header control and always shows its labels.
 */
const ArticleStatusFilter = memo(({ source, variant = "icons" }) => {
  const { showStatus } = useStore(settingsState, { keys: ["showStatus"] })
  const { polyglot } = useStore(polyglotState)
  const isSegmented = variant === "segmented"

  const baseFilterOptions = [
    {
      label: polyglot.t("article_list.filter_status_unread"),
      value: "unread",
      icon: <IconRecord aria-hidden="true" />,
    },
    {
      label: polyglot.t("article_list.filter_status_all"),
      value: "all",
      icon: <IconAlignLeft aria-hidden="true" />,
    },
  ]
  const starredOption = {
    label: polyglot.t("article_list.filter_status_starred"),
    value: "starred",
    icon: <IconStarFill aria-hidden="true" />,
  }
  const filterOptions = ["category", "feed"].includes(source)
    ? [starredOption, ...baseFilterOptions]
    : baseFilterOptions

  const renderRadioButton = (option) => {
    if (isSegmented) {
      return (
        <Radio key={option.value} value={option.value}>
          <span className="list-status-segmented-label">{option.label}</span>
        </Radio>
      )
    }

    const isSelected = showStatus === option.value
    return (
      <Radio key={option.value} value={option.value}>
        {option.icon}
        <span
          className={`entry-panel-filter-label${isSelected ? "" : " entry-panel-filter-label-hidden"}`}
        >
          {option.label}
        </span>
      </Radio>
    )
  }

  return (
    <Radio.Group
      aria-hidden={source === "history" || undefined}
      aria-label={polyglot.t("article_list.filter_status_group_label")}
      className={isSegmented ? "list-status-segmented" : "nf-glass-group entry-panel-filter-group"}
      style={{ visibility: source === "history" ? "hidden" : "visible" }}
      type="button"
      value={showStatus}
      onChange={handleFilterChange}
    >
      {filterOptions.map((option) => renderRadioButton(option))}
    </Radio.Group>
  )
})
ArticleStatusFilter.displayName = "ArticleStatusFilter"

export default ArticleStatusFilter

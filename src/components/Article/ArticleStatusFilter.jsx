import { Radio } from "@arco-design/web-react"
import { IconAlignLeft, IconRecord, IconStarFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { memo, useRef } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import { polyglotState } from "@/hooks/useLanguage"
import { contentState, listStatusState, setSearchStatus } from "@/store/contentState"
import { updateSettings } from "@/store/settingsState"

/**
 * Unread | All (| Starred) status filter, a radio group. The "pills" variant is the list header
 * control (docs/design/list-views.md): round pills, the selected one filled with the accent and
 * showing its icon and label, the others icon only (the label stays as their accessible name and
 * tooltip). The "segmented" variant shows labels only; "icons" shows icon and label on each.
 *
 * The control shows and changes the status of the list now: during a search that is the search's
 * own status (the query stays); without a search it is the saved setting.
 *
 * @param {{ source: string, variant?: "icons" | "segmented" | "pills" }} props
 */
const ArticleStatusFilterBase = ({ source, variant = "icons" }) => {
  const showStatus = useStore(listStatusState)
  const { filterString } = useStore(contentState, { keys: ["filterString"] })
  const { polyglot } = useStore(polyglotState)
  const isSegmented = variant === "segmented"
  const isPills = variant === "pills"
  // Each pill's content span, by status: the tooltip of a pill finds its trigger node from it.
  const contentNodes = useRef({})

  const handleFilterChange = (value) => {
    if (filterString) {
      setSearchStatus(value)
    } else {
      updateSettings({ showStatus: value })
    }
  }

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
    if (isPills) {
      const isSelected = option.value === showStatus
      const radio = (
        <Radio key={option.value} value={option.value}>
          <span
            ref={(node) => {
              contentNodes.current[option.value] = node
            }}
            className="list-status-pill-content"
            data-status={option.value}
          >
            {option.icon}
            <span
              data-pill-label
              className={isSelected ? "list-status-pill-label" : "a11y-visually-hidden"}
            >
              {option.label}
            </span>
          </span>
        </Radio>
      )
      // Arco's Radio takes no ref, and React 19 has no findDOMNode: left to find the pill itself,
      // the tooltip's trigger had no node, and opening it threw in getPopupStyle ("null is not an
      // object (evaluating 'n.offsetParent')"), taking the list to the error page (LIST-ROOM-5).
      // Name the node: the whole pill, as before, so it is still the hover target and the anchor.
      return isSelected ? (
        radio
      ) : (
        <CustomTooltip
          key={option.value}
          mini
          content={option.label}
          triggerProps={{
            getTargetDOMNode: () =>
              contentNodes.current[option.value]?.closest(".arco-radio-button") ?? undefined,
          }}
        >
          {radio}
        </CustomTooltip>
      )
    }

    if (isSegmented) {
      return (
        <Radio key={option.value} value={option.value}>
          <span className="list-status-segmented-label">{option.label}</span>
        </Radio>
      )
    }

    return (
      <Radio key={option.value} value={option.value}>
        {option.icon}
        <span className="entry-panel-filter-label">{option.label}</span>
      </Radio>
    )
  }

  return (
    <Radio.Group
      aria-hidden={source === "history" || undefined}
      aria-label={polyglot.t("article_list.filter_status_group_label")}
      style={{ visibility: source === "history" ? "hidden" : "visible" }}
      type="button"
      value={showStatus}
      className={
        isPills
          ? "list-status-pills"
          : isSegmented
            ? "list-status-segmented"
            : "nf-glass-group entry-panel-filter-group"
      }
      onChange={handleFilterChange}
    >
      {filterOptions.map((option) => renderRadioButton(option))}
    </Radio.Group>
  )
}

const ArticleStatusFilter = memo(ArticleStatusFilterBase)
ArticleStatusFilter.displayName = "ArticleStatusFilter"

export default ArticleStatusFilter

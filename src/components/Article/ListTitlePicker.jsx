import { Divider, Dropdown, Menu } from "@arco-design/web-react"
import {
  IconCalendar,
  IconCheck,
  IconDown,
  IconFolder,
  IconHome,
  IconList,
  IconStar,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useId, useState } from "react"
import { useNavigate } from "react-router"

import { polyglotState } from "@/hooks/useLanguage"
import useWindowClass from "@/hooks/useWindowClass"
import { dataState, unreadTotalState, visibleCategoriesState } from "@/store/dataState"
import { compactNavDestinationsState } from "@/store/settingsState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import {
  COMPACT_NAV_DESTINATIONS,
  resolveCompactNavHiddenDestinations,
} from "@/utils/compact-navigation"
import { formatNavigationCountLabel } from "@/utils/source-navigation"

const formatCount = (count) => new Intl.NumberFormat().format(count)

// The bar destinations as picker rows: same icon, label, count and route as the bottom bar
// itself. "all" is deliberately absent — when it is hidden from the bar, the picker's own
// "All folders" row already navigates to /all, so it is never duplicated.
const NAV_DESTINATION_ROWS = {
  [COMPACT_NAV_DESTINATIONS.HOME]: {
    Icon: IconHome,
    labelKey: "settings.post_login_page_option_home",
    path: "/",
    count: 0,
    countType: "unread",
    showCount: false,
  },
  [COMPACT_NAV_DESTINATIONS.TODAY]: {
    Icon: IconCalendar,
    labelKey: "sidebar.today",
    path: "/today",
    countFrom: "unreadTodayCount",
    countType: "unread",
  },
  [COMPACT_NAV_DESTINATIONS.STARRED]: {
    Icon: IconStar,
    labelKey: "sidebar.starred",
    path: "/starred",
    countFrom: "starredCount",
    countType: "items",
  },
  [COMPACT_NAV_DESTINATIONS.SOURCES]: {
    Icon: IconFolder,
    labelKey: "sidebar.sources",
    path: "/sources",
    count: 0,
    countType: "unread",
    showCount: false,
  },
}

/**
 * The list title (an h1): the view's name with a chevron. It opens a picker of "All folders" and
 * every folder with its unread count, the current one checked, so moving between folders never
 * needs the navigation. On compact widths, one row per bottom-bar destination that the owner
 * hid from the bar sits at the TOP of the picker (canonical order, same icon and label as the
 * bar), so a hidden destination stays reachable by tapping only; wide and medium layouts are
 * unchanged.
 */
const ListTitlePicker = ({ className = "list-title", current, title }) => {
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(visibleCategoriesState)
  const unreadTotal = useStore(unreadTotalState)
  const { isCompact } = useWindowClass()
  const compactNavDestinations = useStore(compactNavDestinationsState)
  const { starredCount, unreadTodayCount } = useStore(dataState, {
    keys: ["starredCount", "unreadTodayCount"],
  })
  const navigate = useNavigate()
  const [visible, setVisible] = useState(false)
  const menuId = `list-title-picker-${useId()}`

  const hiddenNavOptions = isCompact
    ? resolveCompactNavHiddenDestinations(compactNavDestinations)
        .filter((key) => key !== COMPACT_NAV_DESTINATIONS.ALL)
        .map((key) => {
          const row = NAV_DESTINATION_ROWS[key]
          const count =
            row.countFrom === "unreadTodayCount"
              ? unreadTodayCount
              : row.countFrom === "starredCount"
                ? starredCount
                : row.count
          return {
            key: `nav-${key}`,
            navKey: key,
            icon: <row.Icon aria-hidden="true" />,
            label: polyglot.t(row.labelKey),
            count,
            countType: row.countType,
            showCount: row.showCount !== false,
            path: row.path,
            selected: current.from === key,
          }
        })
    : []

  const options = [
    ...hiddenNavOptions,
    {
      key: "all",
      icon: <IconList aria-hidden="true" />,
      label: polyglot.t("article_list.view_picker_all"),
      count: unreadTotal,
      path: "/all",
      selected: current.from === "all",
    },
    ...categories.map((category) => ({
      key: `category-${category.id}`,
      icon: <IconFolder aria-hidden="true" />,
      label: formatCategoryDisplayName(category),
      count: category.unreadCount ?? 0,
      path: `/category/${category.id}`,
      selected: current.from === "category" && String(current.id) === String(category.id),
    })),
  ]

  const allOptionIndex = hiddenNavOptions.length

  const droplist = (
    <Menu
      className="mobile-action-menu list-title-picker-menu"
      id={menuId}
      onClickMenuItem={(key) => {
        setVisible(false)
        const option = options.find((candidate) => candidate.key === key)
        if (option && !option.selected) {
          navigate(option.path)
        }
      }}
    >
      {options.flatMap((option, index) => {
        // Divider after the hidden-destination block (when present) and after "All folders"
        // when folders follow — the same single seam the picker always had.
        const afterHiddenBlock = index === allOptionIndex - 1 && allOptionIndex > 0
        const afterAll = index === allOptionIndex
        const showDivider =
          (afterHiddenBlock && options.length > allOptionIndex) ||
          (afterAll && options.length > allOptionIndex + 1)

        return [
          <Menu.Item
            key={option.key}
            aria-current={option.selected ? "page" : undefined}
            data-testid={option.navKey ? `list-title-pick-${option.navKey}` : undefined}
            aria-label={
              option.navKey
                ? formatNavigationCountLabel(option.label, option.count, {
                    countType: option.countType,
                    polyglot,
                  })
                : polyglot.t("article_list.view_picker_option", {
                    name: option.label,
                    count: option.count,
                  })
            }
          >
            <div className="list-title-picker-item">
              {option.icon}
              <span className="list-title-picker-name">{option.label}</span>
              {option.showCount !== false && (
                <span className="list-title-picker-count">({formatCount(option.count)})</span>
              )}
              <span className="list-title-picker-check">
                {option.selected && <IconCheck aria-hidden="true" />}
              </span>
            </div>
          </Menu.Item>,
          showDivider ? <Divider key={`divider-${index}`} className="list-menu-divider" /> : null,
        ]
      })}
    </Menu>
  )

  return (
    <h1 className={className}>
      <Dropdown
        droplist={droplist}
        popupVisible={visible}
        position="bl"
        trigger="click"
        triggerProps={{ className: "list-title-picker-popup" }}
        onVisibleChange={setVisible}
      >
        <button
          aria-controls={visible ? menuId : undefined}
          aria-expanded={visible}
          aria-haspopup="menu"
          className="list-title-button"
          type="button"
        >
          <span className="list-title-text">{title || " "}</span>
          <IconDown aria-hidden="true" className="list-title-chevron" />
        </button>
      </Dropdown>
    </h1>
  )
}

export default ListTitlePicker

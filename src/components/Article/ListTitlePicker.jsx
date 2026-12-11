import { Divider, Dropdown, Menu } from "@arco-design/web-react"
import { IconCheck, IconDown, IconFolder, IconList } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useId, useState } from "react"
import { useNavigate } from "react-router"

import { polyglotState } from "@/hooks/useLanguage"
import { unreadTotalState, visibleCategoriesState } from "@/store/dataState"
import formatCategoryDisplayName from "@/utils/category-display-name"

const formatCount = (count) => new Intl.NumberFormat().format(count)

/**
 * The list title (an h1): the view's name with a chevron. It opens a picker of "All folders" and
 * every folder with its unread count, the current one checked, so moving between folders never
 * needs the navigation.
 */
const ListTitlePicker = ({ className = "list-title", current, title }) => {
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(visibleCategoriesState)
  const unreadTotal = useStore(unreadTotalState)
  const navigate = useNavigate()
  const [visible, setVisible] = useState(false)
  const menuId = `list-title-picker-${useId()}`

  const options = [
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
      {options.flatMap((option, index) => [
        <Menu.Item
          key={option.key}
          aria-current={option.selected ? "page" : undefined}
          aria-label={polyglot.t("article_list.view_picker_option", {
            name: option.label,
            count: option.count,
          })}
        >
          <div className="list-title-picker-item">
            {option.icon}
            <span className="list-title-picker-name">{option.label}</span>
            <span className="list-title-picker-count">({formatCount(option.count)})</span>
            <span className="list-title-picker-check">
              {option.selected && <IconCheck aria-hidden="true" />}
            </span>
          </div>
        </Menu.Item>,
        index === 0 && options.length > 1 ? (
          <Divider key="divider" className="list-menu-divider" />
        ) : null,
      ])}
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
          <span className="list-title-text">{title || " "}</span>
          <IconDown aria-hidden="true" className="list-title-chevron" />
        </button>
      </Dropdown>
    </h1>
  )
}

export default ListTitlePicker

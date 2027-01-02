import { Button, Divider, Dropdown, Menu } from "@arco-design/web-react"
import {
  IconCalendar,
  IconCheck,
  IconCheckSquare,
  IconClockCircle,
  IconHistory,
  IconLeft,
  IconMore,
  IconPalette,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconSound,
} from "@arco-design/web-react/icon"
import classNames from "classnames"
import { useEffect, useId, useRef, useState } from "react"

import { UpdatedLabel } from "./ListHeaderControls.jsx"

import RailActionCell from "@/components/ui/RailActionCell"
import useModalToggle, { openSettingsTab } from "@/hooks/useModalToggle"
import {
  canListenQueue,
  hasDisplayedEntries,
  listQueueEntries,
  queueStories,
} from "@/platform/listen-queue"
import { openSourceLook } from "@/store/sourceLookState"
import { AGE_BASED_READ_PRESETS } from "@/utils/age-based-mark-read"
import { spokenName } from "@/utils/rail-cell"
import { SETTINGS_TAB_KEYS } from "@/utils/settings-navigation"

const ListMenuItem = ({ icon, label, value }) => (
  <div className="list-menu-item">
    {icon}
    <span className="list-menu-item-label">{label}</span>
    {value && <span className="list-menu-item-value">{value}</span>}
  </div>
)

// Compact lists group bulk actions in More; the rail's More (wide windows) shows only the
// actions the owner moved out of the rail, plus Search when hidden, and "Choose buttons" last.
// `keys` picks the items; the phone menu passes none and gets today's full set.
const ListOptionsMenu = ({
  active = false,
  canMarkOlder,
  canOpenHistory,
  dateValue,
  disabled,
  keys,
  polyglot,
  railTrigger = false,
  railWord = null,
  searchLabel,
  searchValue,
  selectionAvailable,
  showDateFilter,
  sortIcon,
  sortValue,
  sourceFeed,
  triggerRef,
  updatedAt,
  onEnterSelection,
  markAllAction,
  onMarkOlderRead,
  onOpenDate,
  onOpenHistory,
  onOpenSearch,
  onRefresh,
  onToggleSort,
}) => {
  const { setSettingsModalVisible } = useModalToggle()
  const [visible, setVisible] = useState(false)
  const [view, setView] = useState("main")
  const keepOpenRef = useRef(false)
  const menuId = `list-options-menu-${useId()}`
  const menuLabel = polyglot.t("article_list.menu_label")

  useEffect(() => {
    if (!visible) {
      return
    }
    const frame = globalThis.requestAnimationFrame(() => {
      document
        .querySelector(`#${CSS.escape(menuId)}`)
        ?.querySelector('[role="menuitem"]:not([aria-disabled="true"])')
        ?.focus({ preventScroll: true })
    })
    return () => globalThis.cancelAnimationFrame(frame)
  }, [menuId, view, visible])

  useEffect(() => {
    if (!visible) {
      return
    }
    const handleEscape = (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault()
        setVisible(false)
        setView("main")
        globalThis.requestAnimationFrame(() => triggerRef?.current?.focus({ preventScroll: true }))
      }
    }
    document.addEventListener("keydown", handleEscape)
    return () => document.removeEventListener("keydown", handleEscape)
  }, [triggerRef, visible])

  const handleVisibleChange = (nextVisible) => {
    if (!nextVisible && keepOpenRef.current) {
      keepOpenRef.current = false
      return
    }
    setVisible(nextVisible)
    if (!nextVisible) {
      setView("main")
      globalThis.requestAnimationFrame(() => triggerRef?.current?.focus({ preventScroll: true }))
    }
  }

  const handleClickItem = (key, event) => {
    if (key === "older" || key === "back") {
      keepOpenRef.current = true
      setView(key === "older" ? "older" : "main")
      return
    }
    setVisible(false)
    setView("main")
    switch (key) {
      case "search": {
        onOpenSearch?.()

        break
      }
      case "choose-buttons": {
        openSettingsTab(SETTINGS_TAB_KEYS.APPEARANCE)

        break
      }
      case "refresh": {
        onRefresh()

        break
      }
      case "select": {
        onEnterSelection()

        break
      }
      case "listen-list": {
        // The unread stories on screen, or the stories on screen where none is unread.
        void queueStories(listQueueEntries())

        break
      }
      case "date": {
        onOpenDate()

        break
      }
      case "sort": {
        onToggleSort()

        break
      }
      case "history": {
        onOpenHistory()

        break
      }
      case "mark-all": {
        markAllAction?.run()

        break
      }
      case "look": {
        openSourceLook(sourceFeed, event)

        break
      }
      case "settings": {
        setSettingsModalVisible(true)

        break
      }
      default: {
        if (key.startsWith("older-")) {
          onMarkOlderRead(Number(key.slice("older-".length)))
        }
      }
    }
  }

  // Arco's Menu reads its direct children, so the items are plain arrays rather than fragments.
  // The item groups keep the phone menu's dividers; a group with no item leaves no divider behind.
  const itemGroups = [
    ["search"],
    ["refresh", "mark-all", "select", "listen-list"],
    ["date", "sort", "older"],
    ["look", "history", "settings", "choose-buttons"],
  ]
  const activeKeys = keys ?? [
    "refresh",
    "mark-all",
    "select",
    "listen-list",
    "date",
    "sort",
    "older",
    "look",
    "history",
    "settings",
  ]
  const buildItem = (key) => {
    switch (key) {
      case "search": {
        return (
          <Menu.Item key="search">
            <ListMenuItem
              icon={<IconSearch aria-hidden="true" />}
              label={searchLabel ?? polyglot.t("search.search")}
              value={searchValue}
            />
          </Menu.Item>
        )
      }
      case "refresh": {
        return (
          <Menu.Item key="refresh" disabled={disabled}>
            <ListMenuItem
              icon={<IconRefresh aria-hidden="true" />}
              label={polyglot.t("article_list.refresh_tooltip")}
              value={
                updatedAt ? (
                  <UpdatedLabel compact menu polyglot={polyglot} updatedAt={updatedAt} />
                ) : undefined
              }
            />
          </Menu.Item>
        )
      }
      case "mark-all": {
        return (
          canMarkOlder && (
            <Menu.Item key="mark-all" aria-disabled={!markAllAction} disabled={!markAllAction}>
              <ListMenuItem
                icon={<IconCheck aria-hidden="true" />}
                label={polyglot.t("article_list.mark_all_as_read_tooltip")}
              />
            </Menu.Item>
          )
        )
      }
      case "select": {
        return (
          selectionAvailable && (
            <Menu.Item key="select" disabled={disabled}>
              <ListMenuItem
                icon={<IconCheckSquare aria-hidden="true" />}
                label={polyglot.t("article_selection.select_articles")}
              />
            </Menu.Item>
          )
        )
      }
      case "listen-list": {
        return (
          canListenQueue() && (
            <Menu.Item
              key="listen-list"
              data-testid="listen-list"
              disabled={disabled || !hasDisplayedEntries()}
            >
              <ListMenuItem
                icon={<IconSound aria-hidden="true" />}
                label={polyglot.t("listen.listen_list")}
              />
            </Menu.Item>
          )
        )
      }
      case "date": {
        return (
          showDateFilter && (
            <Menu.Item key="date">
              <ListMenuItem
                icon={<IconCalendar aria-hidden="true" />}
                label={polyglot.t("article_list.menu_date")}
                value={dateValue}
              />
            </Menu.Item>
          )
        )
      }
      case "sort": {
        return (
          <Menu.Item key="sort">
            <ListMenuItem
              icon={sortIcon}
              label={polyglot.t("article_list.menu_sort")}
              value={sortValue}
            />
          </Menu.Item>
        )
      }
      case "older": {
        return (
          canMarkOlder && (
            <Menu.Item key="older" disabled={disabled}>
              <ListMenuItem
                icon={<IconClockCircle aria-hidden="true" />}
                label={polyglot.t("article_list.mark_older_as_read_tooltip")}
              />
            </Menu.Item>
          )
        )
      }
      case "history": {
        return (
          canOpenHistory && (
            <Menu.Item key="history">
              <ListMenuItem
                icon={<IconHistory aria-hidden="true" />}
                label={polyglot.t("sidebar.history")}
              />
            </Menu.Item>
          )
        )
      }
      case "look": {
        return (
          sourceFeed && (
            <Menu.Item key="look" aria-haspopup="dialog">
              <ListMenuItem
                icon={<IconPalette aria-hidden="true" />}
                label={polyglot.t("article_list.menu_source_look")}
              />
            </Menu.Item>
          )
        )
      }
      case "settings": {
        return (
          <Menu.Item key="settings" aria-haspopup="dialog">
            <ListMenuItem
              icon={<IconSettings aria-hidden="true" />}
              label={polyglot.t("sidebar.settings")}
            />
          </Menu.Item>
        )
      }
      case "choose-buttons": {
        return (
          <Menu.Item key="choose-buttons" aria-haspopup="dialog">
            <ListMenuItem
              icon={<IconSettings aria-hidden="true" />}
              label={polyglot.t("article_list.menu_choose_buttons")}
            />
          </Menu.Item>
        )
      }
      default: {
        return null
      }
    }
  }
  const mainItems = []
  for (const group of itemGroups) {
    const groupItems = group
      .filter((key) => activeKeys.includes(key))
      .map((key) => buildItem(key))
      .filter(Boolean)
    if (groupItems.length === 0) {
      continue
    }
    if (mainItems.length > 0) {
      mainItems.push(<Divider key={`divider-${mainItems.length}`} className="list-menu-divider" />)
    }
    mainItems.push(...groupItems)
  }
  const olderItems = [
    <Menu.Item key="back">
      <ListMenuItem
        icon={<IconLeft aria-hidden="true" />}
        label={polyglot.t("article_list.menu_back")}
      />
    </Menu.Item>,
    <Divider key="divider-presets" className="list-menu-divider" />,
    ...AGE_BASED_READ_PRESETS.map((days) => (
      <Menu.Item key={`older-${days}`}>
        <ListMenuItem
          label={polyglot.t("article_list.mark_older_as_read_preset", {
            age: polyglot.t("date.days", days),
          })}
        />
      </Menu.Item>
    )),
  ]

  return (
    <RailActionCell word={railWord}>
      <Dropdown
        popupVisible={visible}
        position="br"
        trigger="click"
        droplist={
          <Menu
            className="mobile-action-menu list-options-menu"
            id={menuId}
            onClickMenuItem={handleClickItem}
          >
            {view === "older" ? olderItems : mainItems}
          </Menu>
        }
        onVisibleChange={handleVisibleChange}
      >
        <Button
          ref={triggerRef}
          aria-controls={visible ? menuId : undefined}
          aria-expanded={visible}
          aria-haspopup="menu"
          aria-label={spokenName(menuLabel, railWord)}
          icon={<IconMore aria-hidden="true" />}
          shape="circle"
          size="small"
          className={classNames(
            railTrigger
              ? "nf-glass-control list-rail-button list-options-trigger"
              : "list-header-button list-options-trigger mark-older-read-trigger",
            { "nf-glass-control-active": railTrigger && active },
          )}
        />
      </Dropdown>
    </RailActionCell>
  )
}

export default ListOptionsMenu

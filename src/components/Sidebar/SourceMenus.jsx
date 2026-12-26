/* eslint-disable react-refresh/only-export-components -- these are menu builders, not components */
import { Divider, Menu } from "@arco-design/web-react"
import {
  IconDelete,
  IconEdit,
  IconHome,
  IconMinusCircle,
  IconMobile,
  IconPalette,
  IconPushpin,
  IconRefresh,
  IconRight,
} from "@arco-design/web-react/icon"

import { callNative } from "@/platform/bridge"
import { addableItemsState } from "@/store/nativeAppState"
import { openSourceLook } from "@/store/sourceLookState"

const MenuItem = Menu.Item

const MenuRow = ({ children, icon }) => (
  <div className="settings-menu-item">
    <span>{children}</span>
    {icon}
  </div>
)

const dangerStyle = { color: "var(--color-danger-light-4)" }

const homePageItem = ({ homePageReady, isHomePage, polyglot, onSetHomePage }) => (
  <MenuItem
    key="set-home-page"
    disabled={!homePageReady || isHomePage}
    onClick={() => onSetHomePage()}
  >
    <div className="settings-menu-item">
      <span>
        {polyglot.t(
          isHomePage
            ? "sidebar.context_menu.current_home_page"
            : "sidebar.context_menu.set_as_home_page",
        )}
      </span>
      <IconHome aria-hidden="true" />
    </div>
  </MenuItem>
)

// Android only: the system asks where to put an icon that opens this source.
const homeScreenItem = ({ feed, polyglot }) =>
  addableItemsState.get().includes("shortcut") && (
    <MenuItem
      key="pin-feed"
      onClick={() => void callNative("pinSource", { id: feed.id, title: feed.title })}
    >
      <MenuRow icon={<IconMobile aria-hidden="true" />}>
        {polyglot.t("sidebar.context_menu.add_to_home_screen")}
      </MenuRow>
    </MenuItem>
  )

// Action menus shared by the Sidebar (context menu) and the Sources page (⋯ button). They are
// plain functions, not components, because Arco's Dropdown clones the element it is given.
export const buildFeedActionsMenu = ({
  feed,
  homePageReady,
  isHomePage,
  isPinned = false,
  polyglot,
  onDelete,
  onEdit,
  onMarkAllAsRead,
  onRefresh,
  onSetHomePage,
  onTogglePin,
}) => (
  <Menu className="mobile-action-menu">
    {onTogglePin && (
      <MenuItem key="toggle-pin-feed" onClick={() => onTogglePin(feed)}>
        <MenuRow
          icon={<IconPushpin aria-hidden="true" fill={isPinned ? "currentColor" : "none"} />}
        >
          {polyglot.t(
            isPinned ? "sidebar.context_menu.unpin_source" : "sidebar.context_menu.pin_source",
          )}
        </MenuRow>
      </MenuItem>
    )}

    <MenuItem key="edit-feed" onClick={() => onEdit(feed)}>
      <MenuRow icon={<IconEdit />}>{polyglot.t("sidebar.context_menu.edit_feed")}</MenuRow>
    </MenuItem>

    <MenuItem key="look-feed" onClick={(event) => openSourceLook(feed, event)}>
      <MenuRow icon={<IconPalette aria-hidden="true" />}>
        {polyglot.t("sidebar.context_menu.look_feed")}
      </MenuRow>
    </MenuItem>

    <MenuItem key="refresh-feed" onClick={() => onRefresh(feed)}>
      <MenuRow icon={<IconRefresh />}>{polyglot.t("sidebar.context_menu.refresh_feed")}</MenuRow>
    </MenuItem>

    <MenuItem key="mark-all-as-read" onClick={() => onMarkAllAsRead(feed)}>
      <MenuRow icon={<IconMinusCircle />}>
        {polyglot.t("sidebar.context_menu.mark_all_as_read")}
      </MenuRow>
    </MenuItem>

    <Divider style={{ margin: "4px 0" }} />

    <MenuItem key="delete-feed" onClick={() => onDelete(feed)}>
      <div className="settings-menu-item">
        <span style={dangerStyle}>{polyglot.t("sidebar.context_menu.delete_feed")}</span>
        <IconDelete style={dangerStyle} />
      </div>
    </MenuItem>

    <Divider style={{ margin: "4px 0" }} />

    {homeScreenItem({ feed, polyglot })}
    {homePageItem({ homePageReady, isHomePage, polyglot, onSetHomePage })}
  </Menu>
)

export const buildCategoryActionsMenu = ({
  canDelete,
  category,
  homePageReady,
  isHomePage,
  polyglot,
  onDelete,
  onEdit,
  onMarkAllAsRead,
  onOpen,
  onRefresh,
  onSetHomePage,
}) => (
  <Menu className="mobile-action-menu">
    {onOpen && (
      <MenuItem key="open-category" onClick={() => onOpen(category)}>
        <MenuRow icon={<IconRight aria-hidden="true" />}>
          {polyglot.t("sidebar.context_menu.open_category")}
        </MenuRow>
      </MenuItem>
    )}

    <MenuItem key="edit-category" onClick={() => onEdit(category)}>
      <MenuRow icon={<IconEdit />}>{polyglot.t("sidebar.context_menu.edit_category")}</MenuRow>
    </MenuItem>

    <MenuItem key="refresh-category" onClick={() => onRefresh(category)}>
      <MenuRow icon={<IconRefresh />}>
        {polyglot.t("sidebar.context_menu.refresh_category")}
      </MenuRow>
    </MenuItem>

    <MenuItem key="mark-all-as-read" onClick={() => onMarkAllAsRead(category)}>
      <MenuRow icon={<IconMinusCircle />}>
        {polyglot.t("sidebar.context_menu.mark_all_as_read")}
      </MenuRow>
    </MenuItem>

    {canDelete && (
      <>
        <Divider style={{ margin: "4px 0" }} />

        <MenuItem key="delete-category" onClick={() => onDelete(category)}>
          <div className="settings-menu-item">
            <span style={dangerStyle}>{polyglot.t("sidebar.context_menu.delete_category")}</span>
            <IconDelete style={dangerStyle} />
          </div>
        </MenuItem>
      </>
    )}

    <Divider style={{ margin: "4px 0" }} />

    {homePageItem({ homePageReady, isHomePage, polyglot, onSetHomePage })}
  </Menu>
)

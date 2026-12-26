import { Button, Dropdown, Menu, Space } from "@arco-design/web-react"
import { IconDelete, IconEdit, IconMore, IconRefresh } from "@arco-design/web-react/icon"
import { useRef, useState } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"

/** What can be done with one source of the table: buttons with a mouse, one menu on touch screens. */
const FeedRowActions = ({ record, polyglot, onDelete, onEdit, onRefresh }) => {
  const [menuVisible, setMenuVisible] = useState(false)
  /** @type {import("react").RefObject<any>} */
  const triggerRef = useRef(null)
  const editLabel = polyglot.t("feed_table.table_feed_edit_tooltip")
  const refreshLabel = polyglot.t("feed_table.table_feed_refresh_tooltip")
  const removeLabel = polyglot.t("feed_table.table_feed_remove_tooltip")

  const handleMenuAction = (action) => {
    setMenuVisible(false)
    triggerRef.current?.focus({ preventScroll: true })
    action(record)
  }

  const mobileActionMenu = (
    <Menu className="feed-row-action-menu">
      <Menu.Item key="edit" onClick={() => handleMenuAction(onEdit)}>
        <IconEdit aria-hidden="true" />
        {polyglot.t("sidebar.context_menu.edit_feed")}
      </Menu.Item>
      <Menu.Item key="refresh" onClick={() => handleMenuAction(onRefresh)}>
        <IconRefresh aria-hidden="true" />
        {polyglot.t("sidebar.context_menu.refresh_feed")}
      </Menu.Item>
      <Menu.Item
        key="delete"
        className="feed-row-action-danger"
        onClick={() => handleMenuAction(onDelete)}
      >
        <IconDelete aria-hidden="true" />
        {polyglot.t("sidebar.context_menu.delete_feed")}
      </Menu.Item>
    </Menu>
  )

  return (
    <>
      <Space className="feed-desktop-actions" size={4}>
        <CustomTooltip mini content={editLabel}>
          <Button
            aria-haspopup="dialog"
            aria-label={editLabel}
            data-feed-edit-id={record.key}
            icon={<IconEdit aria-hidden="true" />}
            shape="circle"
            size="mini"
            onClick={() => onEdit(record)}
          />
        </CustomTooltip>
        <CustomTooltip mini content={refreshLabel}>
          <Button
            aria-label={refreshLabel}
            icon={<IconRefresh aria-hidden="true" />}
            shape="circle"
            size="mini"
            onClick={() => onRefresh(record)}
          />
        </CustomTooltip>
        <CustomTooltip mini content={removeLabel}>
          <Button
            aria-label={removeLabel}
            icon={<IconDelete aria-hidden="true" />}
            shape="circle"
            size="mini"
            onClick={() => onDelete(record)}
          />
        </CustomTooltip>
      </Space>
      <div className="feed-mobile-actions">
        <Dropdown
          droplist={mobileActionMenu}
          popupVisible={menuVisible}
          position="br"
          trigger="click"
          onVisibleChange={setMenuVisible}
        >
          <Button
            ref={triggerRef}
            aria-expanded={menuVisible}
            aria-haspopup="menu"
            aria-label={polyglot.t("article_card.more_actions_tooltip")}
            className="feed-more-action"
            data-feed-edit-id={record.key}
            icon={<IconMore aria-hidden="true" />}
            size="mini"
          >
            {polyglot.t("feed_table.table_feed_more")}
          </Button>
        </Dropdown>
      </div>
    </>
  )
}

export default FeedRowActions

import { Button, Dropdown, Menu } from "@arco-design/web-react"
import { IconMoreVertical } from "@arco-design/web-react/icon"
import { useState } from "react"

// Follow and the overflow menu at the end of a headline row. Both are 44px touch targets and sit
// above the row's whole-card link.
const DiscoverRowActions = ({ busy, disabled, item, onBlock, onFollow, polyglot }) => {
  const [menuVisible, setMenuVisible] = useState(false)
  return (
    <>
      <Button
        aria-label={polyglot.t("discover.follow_aria", { name: item.sourceName })}
        className="discover-follow-button"
        data-testid="discover-follow"
        disabled={disabled && !busy}
        loading={busy}
        type="outline"
        onClick={() => onFollow(item)}
      >
        {polyglot.t("discover.follow")}
      </Button>
      <Dropdown
        popupVisible={menuVisible}
        position="br"
        trigger="click"
        droplist={
          <Menu
            onClickMenuItem={() => {
              setMenuVisible(false)
              onBlock(item)
            }}
          >
            <Menu.Item key="block">{polyglot.t("discover.block_source")}</Menu.Item>
          </Menu>
        }
        onVisibleChange={setMenuVisible}
      >
        <Button
          aria-expanded={menuVisible}
          aria-haspopup="menu"
          aria-label={polyglot.t("discover.more_actions", { name: item.sourceName })}
          className="discover-more-button"
          icon={<IconMoreVertical aria-hidden="true" />}
          shape="circle"
          type="text"
        />
      </Dropdown>
    </>
  )
}

export default DiscoverRowActions

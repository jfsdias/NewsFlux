import {
  IconCalendar,
  IconCheck,
  IconCheckSquare,
  IconClockCircle,
  IconRefresh,
  IconSearch,
  IconSortAscending,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import PickRows from "./PickRows"

import { polyglotState } from "@/hooks/useLanguage"
import { listRailButtonsState, updateSettings } from "@/store/settingsState"
import { LIST_RAIL_BUTTONS, toggleListRailButton } from "@/utils/list-rail-buttons"

import "./BottomBarPicker.css"

// The seven rail buttons with the same icons and labels the rail and the phone menu use, in the
// rail's canonical order.
const RAIL_BUTTON_ROWS = [
  { key: LIST_RAIL_BUTTONS.SEARCH, Icon: IconSearch, labelKey: "search.search" },
  { key: LIST_RAIL_BUTTONS.DATE, Icon: IconCalendar, labelKey: "article_list.menu_date" },
  { key: LIST_RAIL_BUTTONS.SORT, Icon: IconSortAscending, labelKey: "article_list.menu_sort" },
  {
    key: LIST_RAIL_BUTTONS.SELECT,
    Icon: IconCheckSquare,
    labelKey: "article_selection.select_articles",
  },
  {
    key: LIST_RAIL_BUTTONS.OLDER,
    Icon: IconClockCircle,
    labelKey: "article_list.mark_older_as_read_tooltip",
  },
  { key: LIST_RAIL_BUTTONS.REFRESH, Icon: IconRefresh, labelKey: "article_list.refresh_tooltip" },
  {
    key: LIST_RAIL_BUTTONS.MARK_ALL,
    Icon: IconCheck,
    labelKey: "article_list.mark_all_as_read_tooltip",
  },
]

// Settings > Appearance > Navigation > List buttons: which buttons stay in the list's control rail
// on wide screens. The others move to the rail's More button. All seven stay until the owner
// chooses; an empty pick is valid (only More stays). No lock rule, unlike the bottom bar.
const ListButtonsPicker = () => {
  const { polyglot } = useStore(polyglotState)
  const buttons = useStore(listRailButtonsState)

  const handleToggle = (key) => {
    const next = toggleListRailButton(buttons, key)
    if (next) {
      updateSettings({ listRailButtons: next })
    }
  }

  return (
    <div className="bottom-bar-picker list-buttons-picker">
      <PickRows
        groupLabel={polyglot.t("appearance.list_buttons_title")}
        groupTestId="list-buttons-picker"
        rows={RAIL_BUTTON_ROWS}
        selected={buttons}
        testIdPrefix="list-buttons-pick"
        onToggle={handleToggle}
      />
    </div>
  )
}

export default ListButtonsPicker

import {
  IconBook,
  IconCommand,
  IconCompass,
  IconFile,
  IconFolder,
  IconSettings,
  IconSkin,
} from "@arco-design/web-react/icon"

import Appearance from "./Appearance"
import CategoryList from "./CategoryList"
import DiscoverSettings from "./DiscoverSettings"
import FeedList from "./FeedList"
import General from "./General"
import Hotkeys from "./Hotkeys"
import ReadingPage from "./ReadingPage"

import { SETTINGS_TAB_KEYS } from "@/utils/settings-navigation"

// Shared by the desktop tabs and the compact category list.
const TAB_CONTENT = {
  [SETTINGS_TAB_KEYS.GENERAL]: { Component: General, Icon: IconSettings },
  [SETTINGS_TAB_KEYS.READING]: { Component: ReadingPage, Icon: IconBook },
  [SETTINGS_TAB_KEYS.APPEARANCE]: { Component: Appearance, Icon: IconSkin },
  [SETTINGS_TAB_KEYS.FEEDS]: { Component: FeedList, Icon: IconFile },
  [SETTINGS_TAB_KEYS.CATEGORIES]: { Component: CategoryList, Icon: IconFolder },
  [SETTINGS_TAB_KEYS.HOTKEYS]: { Component: Hotkeys, Icon: IconCommand },
  [SETTINGS_TAB_KEYS.DISCOVER]: { Component: DiscoverSettings, Icon: IconCompass },
}

export default TAB_CONTENT

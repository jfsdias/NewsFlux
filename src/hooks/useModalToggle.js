import { useStore } from "@nanostores/react"
import { map } from "nanostores"

import createSetter from "@/utils/nanostores"
import { DEFAULT_SETTINGS_TAB } from "@/utils/settings-navigation"

const state = map({
  addFeedModalVisible: false,
  sharedFeedUrl: null, // Empty string requests a blank dialog.
  settingsModalVisible: false,
  // Set by the /settings route: Settings opens once the app is back on a page (see SettingsModal).
  settingsOpenRequested: false,
  settingsTabsActiveTab: DEFAULT_SETTINGS_TAB,
})

export const setSharedFeedUrl = createSetter(state, "sharedFeedUrl")
const setAddFeedModalVisible = createSetter(state, "addFeedModalVisible")
const setSettingsModalVisible = createSetter(state, "settingsModalVisible")
const setSettingsTabsActiveTab = createSetter(state, "settingsTabsActiveTab")
export const setSettingsOpenRequested = createSetter(state, "settingsOpenRequested")
/** A link, widget or notification leads elsewhere: nothing may stay open over its page. */
export const closeModals = () => {
  setAddFeedModalVisible(false)
  setSettingsModalVisible(false)
}

const useModalToggle = () => {
  const {
    sharedFeedUrl,
    addFeedModalVisible,
    settingsModalVisible,
    settingsOpenRequested,
    settingsTabsActiveTab,
  } = useStore(state)

  return {
    sharedFeedUrl,
    addFeedModalVisible,
    setAddFeedModalVisible,
    settingsModalVisible,
    setSettingsModalVisible,
    settingsOpenRequested,
    settingsTabsActiveTab,
    setSettingsTabsActiveTab,
  }
}

export default useModalToggle

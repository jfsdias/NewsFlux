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
  // The closed phone shows a list of categories (null) that opens one of them at a time.
  settingsCompactPage: null,
})

export const setSharedFeedUrl = createSetter(state, "sharedFeedUrl")
const setAddFeedModalVisible = createSetter(state, "addFeedModalVisible")
const setSettingsModalVisible = createSetter(state, "settingsModalVisible")
const setSettingsTabsActiveTab = createSetter(state, "settingsTabsActiveTab")
export const setSettingsCompactPage = createSetter(state, "settingsCompactPage")
export const setSettingsOpenRequested = createSetter(state, "settingsOpenRequested")
/** Opens Settings on one page, in the tabs and in the closed phone's list alike. */
export const openSettingsTab = (tab) => {
  setSettingsTabsActiveTab(tab)
  setSettingsCompactPage(tab)
  setSettingsModalVisible(true)
}
/** Closes Settings; the next opening starts from its first page. */
export const closeSettings = () => {
  setSettingsModalVisible(false)
  setSettingsTabsActiveTab(DEFAULT_SETTINGS_TAB)
  setSettingsCompactPage(null)
}
/** A link, widget or notification leads elsewhere: nothing may stay open over its page. */
export const closeModals = () => {
  setAddFeedModalVisible(false)
  closeSettings()
}

const useModalToggle = () => {
  const {
    sharedFeedUrl,
    addFeedModalVisible,
    settingsModalVisible,
    settingsCompactPage,
    settingsOpenRequested,
    settingsTabsActiveTab,
  } = useStore(state)

  return {
    sharedFeedUrl,
    addFeedModalVisible,
    setAddFeedModalVisible,
    settingsModalVisible,
    setSettingsModalVisible,
    settingsCompactPage,
    settingsOpenRequested,
    settingsTabsActiveTab,
    setSettingsTabsActiveTab,
  }
}

export default useModalToggle

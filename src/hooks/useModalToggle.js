import { useStore } from "@nanostores/react"
import { map } from "nanostores"

import createSetter from "@/utils/nanostores"
import { DEFAULT_SETTINGS_TAB } from "@/utils/settings-navigation"

const state = map({
  addFeedModalVisible: false,
  sharedFeedUrl: null, // Empty string requests a blank dialog.
  // The shared link of /subscribe with an address: { url, title }, waiting in the choice sheet.
  sharedLink: null,
  settingsModalVisible: false,
  // Set by the /settings route: Settings opens once the app is back on a page (see SettingsModal).
  settingsOpenRequested: false,
  settingsTabsActiveTab: DEFAULT_SETTINGS_TAB,
  // Under the desktop width Settings shows a list of categories (null) that opens one at a time.
  settingsCompactPage: null,
})

export const setSharedFeedUrl = createSetter(state, "sharedFeedUrl")
export const setSharedLink = createSetter(state, "sharedLink")
export const getSharedLink = () => state.get().sharedLink
/** Closes the sheet of one shared page, unless another share has taken its place. */
export const closeSharedLink = (link) => {
  if (getSharedLink() === link) {
    setSharedLink(null)
  }
}
const setAddFeedModalVisible = createSetter(state, "addFeedModalVisible")
const setSettingsModalVisible = createSetter(state, "settingsModalVisible")
// The tabs and the list open the same page, so a turn across the desktop width keeps it.
const setSettingsTabsActiveTab = (tab) => {
  state.setKey("settingsTabsActiveTab", tab)
  state.setKey("settingsCompactPage", tab)
}
export const setSettingsCompactPage = (page) => {
  state.setKey("settingsCompactPage", page)
  if (page) {
    state.setKey("settingsTabsActiveTab", page)
  }
}
export const setSettingsOpenRequested = createSetter(state, "settingsOpenRequested")
/** Opens Settings on one page, in the tabs and in the list of categories alike. */
export const openSettingsTab = (tab) => {
  setSettingsTabsActiveTab(tab)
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
  setSharedLink(null)
  closeSettings()
}

const useModalToggle = () => {
  const {
    sharedFeedUrl,
    sharedLink,
    addFeedModalVisible,
    settingsModalVisible,
    settingsCompactPage,
    settingsOpenRequested,
    settingsTabsActiveTab,
  } = useStore(state)

  return {
    sharedFeedUrl,
    sharedLink,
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

import { useStore } from "@nanostores/react"

import EditableTagGroup from "./EditableTagGroup"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import { hotkeysState } from "@/store/hotkeysState"

const Hotkeys = () => {
  const { polyglot } = useStore(polyglotState)
  const hotkeys = useStore(hotkeysState)

  const hotkeyActions = [
    "navigateToPreviousArticle",
    "navigateToPreviousUnreadArticle",
    "navigateToPreviousCategory",
    "navigateToNextArticle",
    "navigateToNextUnreadArticle",
    "navigateToNextCategory",
    "scrollArticleUp",
    "scrollArticleDown",
    "openLinkExternally",
    "toggleReadStatus",
    "fetchOriginalArticle",
    "toggleStarStatus",
    "saveToThirdPartyServices",
    "openPhotoSlider",
    "openSearchModal",
    "refreshArticleList",
    "exitDetailView",
    "showHotkeysSettings",
  ]

  return (
    <SettingSection title={polyglot.t("settings.hotkeys")}>
      {hotkeyActions.map((action) => {
        const description = polyglot.t(`hotkeys.${action}`)
        return (
          <SettingItem key={action} title={description}>
            <EditableTagGroup keys={hotkeys[action]} record={{ action, description }} />
          </SettingItem>
        )
      })}
    </SettingSection>
  )
}

export default Hotkeys

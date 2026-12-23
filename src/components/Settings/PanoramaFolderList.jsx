import { Radio } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import SettingItem from "./SettingItem"

import { polyglotState } from "@/hooks/useLanguage"
import { panoramaFoldersState } from "@/store/panoramaFeedsState"
import { panoramaScopesState, updateSettings } from "@/store/settingsState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { PANORAMA_SCOPES, withFolderScope } from "@/utils/panorama-scopes"

const NONE = "none"

const setFolderScope = (folderId, choice) =>
  updateSettings({
    panoramaScopes: withFolderScope(
      panoramaScopesState.get(),
      folderId,
      choice === NONE ? null : choice,
    ),
  })

/** One row per folder with sources: None, Local, National or World. Each choice is saved at once. */
const PanoramaFolderList = () => {
  const { polyglot } = useStore(polyglotState)
  const folders = useStore(panoramaFoldersState)
  const scopes = useStore(panoramaScopesState)

  if (folders.length === 0) {
    return (
      <div className="home-page-picker-empty" role="status">
        {polyglot.t("settings.panorama_folders_empty")}
      </div>
    )
  }
  return folders.map((folder) => {
    const name = formatCategoryDisplayName(folder)
    return (
      <SettingItem
        key={folder.id}
        description={polyglot.t("home_page.essentials_sources", { smart_count: folder.feedCount })}
        title={name}
      >
        <Radio.Group
          aria-label={name}
          name={`panorama-folder-${folder.id}`}
          value={scopes[folder.id] ?? NONE}
          onChange={(choice) => setFolderScope(folder.id, choice)}
        >
          <Radio value={NONE}>{polyglot.t("settings.panorama_folders_none")}</Radio>
          {PANORAMA_SCOPES.map((scope) => (
            <Radio key={scope} value={scope}>
              {polyglot.t(`home_page.panorama_scope_${scope}`)}
            </Radio>
          ))}
        </Radio.Group>
      </SettingItem>
    )
  })
}

export default PanoramaFolderList

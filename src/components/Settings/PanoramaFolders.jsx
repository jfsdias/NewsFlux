import { Button } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import PanoramaFolderList from "./PanoramaFolderList"
import SettingItem from "./SettingItem"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import { panoramaFoldersState } from "@/store/panoramaFeedsState"
import { panoramaScopesState } from "@/store/settingsState"

import "./HomePagePicker.css"
import "./PanoramaFolders.css"

// The dialog opens on its close button, not on the first folder's choice, where an arrow key or a
// switch control would already change a mark.
const focusCloseButton = () =>
  globalThis.setTimeout(() => {
    /** @type {HTMLElement | null} */
    const button = document.querySelector(".panorama-folders-modal .accessible-modal-close-button")
    button?.focus()
  })

/** Which folders are local, national or world in the Home panorama: a button and its dialog. */
const PanoramaFolders = () => {
  const { polyglot } = useStore(polyglotState)
  const folders = useStore(panoramaFoldersState)
  const scopes = useStore(panoramaScopesState)
  const { isBelowMedium } = useScreenWidth()
  const [open, setOpen] = useState(false)
  const marked = folders.filter(({ id }) => scopes[id]).length
  const title = polyglot.t("settings.panorama_folders_label")

  return (
    <SettingItem description={polyglot.t("settings.panorama_folders_description")} title={title}>
      <Button
        aria-haspopup="dialog"
        className="settings-touch-target"
        onClick={() => setOpen(true)}
      >
        {marked > 0
          ? polyglot.t("settings.panorama_folders_chosen", { smart_count: marked })
          : polyglot.t("settings.panorama_folders_choose")}
      </Button>
      <AccessibleModal
        unmountOnExit
        afterOpen={focusCloseButton}
        alignCenter={!isBelowMedium}
        className="home-page-picker-modal panorama-folders-modal"
        closeLabel={polyglot.t("actions.close_dialog", { name: title })}
        dialogLabel={title}
        footer={null}
        title={title}
        visible={open}
        wrapClassName="home-page-picker-modal-wrapper"
        onCancel={() => setOpen(false)}
      >
        <p className="panorama-folders-rule">{polyglot.t("settings.panorama_folders_rule")}</p>
        <div className="home-page-picker-content">
          <PanoramaFolderList />
        </div>
      </AccessibleModal>
    </SettingItem>
  )
}

export default PanoramaFolders

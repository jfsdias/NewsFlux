import { Button, Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import MuteDurationPicker from "./MuteDurationPicker"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"
import {
  addMuteRule,
  closeMuteSourceRequest,
  muteScopeState,
  muteSourceRequestState,
} from "@/store/muteState"
import { DEFAULT_MUTE_DURATION, MUTE_KINDS } from "@/utils/mutes"

import "./Mutes.css"

// Opened from the entry and reader menus through `requestMuteSource({ id, title })`.
const MuteSourceDialog = () => {
  const { polyglot } = useStore(polyglotState)
  const source = useStore(muteSourceRequestState)
  const scope = useStore(muteScopeState)
  const [duration, setDuration] = useState(DEFAULT_MUTE_DURATION)
  const name = source?.title || polyglot.t("mutes.source_unknown")

  const confirm = () => {
    if (!source || !scope) {
      return
    }
    addMuteRule({
      kind: MUTE_KINDS.SOURCE,
      feedId: source.id,
      scope,
      title: source.title,
      duration,
    })
    Message.success(polyglot.t("mutes.added", { name }))
    closeMuteSourceRequest()
  }

  return (
    <AccessibleModal
      unmountOnExit
      afterClose={() => setDuration(DEFAULT_MUTE_DURATION)}
      className="modal-style mute-dialog"
      title={polyglot.t("mutes.source_dialog_title", { name })}
      visible={source !== null}
      closeLabel={polyglot.t("actions.close_dialog", {
        name: polyglot.t("mutes.source_dialog_title", { name }),
      })}
      footer={
        <>
          <Button className="mute-dialog__button" onClick={closeMuteSourceRequest}>
            {polyglot.t("mutes.source_dialog_cancel")}
          </Button>
          <Button
            className="mute-dialog__button"
            disabled={!scope}
            type="primary"
            onClick={confirm}
          >
            {polyglot.t("mutes.source_dialog_confirm")}
          </Button>
        </>
      }
      onCancel={closeMuteSourceRequest}
    >
      <p className="mute-dialog__description">{polyglot.t("mutes.source_dialog_description")}</p>
      <MuteDurationPicker value={duration} onChange={setDuration} />
    </AccessibleModal>
  )
}

export default MuteSourceDialog

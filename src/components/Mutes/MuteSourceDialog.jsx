import { Button, Input, Message, Radio } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import MuteDurationPicker from "./MuteDurationPicker"
import MutePreview from "./MutePreview"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"
import {
  addMuteRule,
  closeMuteSourceRequest,
  muteScopeState,
  muteSourceRequestState,
} from "@/store/muteState"
import {
  DEFAULT_MUTE_DURATION,
  getMuteDescriptionKey,
  getMuteName,
  MUTE_KINDS,
  parseMuteTerm,
} from "@/utils/mutes"

import "./Mutes.css"

// Where a word is muted: this source (the default, as before) or every source, as Settings does.
const WHERE_THIS = "this"
const WHERE_ALL = "all"

// Opened from the entry and reader menus through `requestMuteSource({ id, title })`: mutes the whole
// source, or a word in it.
const MuteSourceDialog = () => {
  const { polyglot } = useStore(polyglotState)
  const source = useStore(muteSourceRequestState)
  const scope = useStore(muteScopeState)
  const [kind, setKind] = useState(/** @type {string} */ (MUTE_KINDS.SOURCE))
  const [where, setWhere] = useState(WHERE_THIS)
  const [text, setText] = useState("")
  const [duration, setDuration] = useState(DEFAULT_MUTE_DURATION)
  const byWord = kind === MUTE_KINDS.SOURCE_WORD
  const everySource = byWord && where === WHERE_ALL
  const term = byWord ? parseMuteTerm(text) : ""
  const title = polyglot.t("mutes.source_dialog_title", {
    name: source?.title || polyglot.t("mutes.source_unknown"),
  })

  const reset = () => {
    setKind(MUTE_KINDS.SOURCE)
    setWhere(WHERE_THIS)
    setText("")
    setDuration(DEFAULT_MUTE_DURATION)
  }

  const confirm = () => {
    if (!source || !scope || (byWord && !term)) {
      return
    }
    // A word in every source is a word mute: the same kind Settings makes.
    const mute = everySource
      ? { kind: MUTE_KINDS.WORD, term }
      : { kind, term, feedId: source.id, scope, title: source.title }
    addMuteRule({ ...mute, duration })
    Message.success(polyglot.t("mutes.added", { name: getMuteName(mute, polyglot) }))
    closeMuteSourceRequest()
  }

  return (
    <AccessibleModal
      unmountOnExit
      afterClose={reset}
      className="modal-style mute-dialog"
      closeLabel={polyglot.t("actions.close_dialog", { name: title })}
      title={title}
      visible={source !== null}
      footer={
        <>
          <Button className="mute-dialog__button" onClick={closeMuteSourceRequest}>
            {polyglot.t("mutes.source_dialog_cancel")}
          </Button>
          <Button
            className="mute-dialog__button"
            disabled={!scope || (byWord && !term)}
            type="primary"
            onClick={confirm}
          >
            {polyglot.t(byWord ? "mutes.word_dialog_confirm" : "mutes.source_dialog_confirm")}
          </Button>
        </>
      }
      onCancel={closeMuteSourceRequest}
    >
      <Radio.Group
        aria-label={polyglot.t("mutes.what_label")}
        className="mute-picker mute-dialog__what"
        type="button"
        value={kind}
        onChange={setKind}
      >
        <Radio value={MUTE_KINDS.SOURCE}>{polyglot.t("mutes.what_source")}</Radio>
        <Radio value={MUTE_KINDS.SOURCE_WORD}>{polyglot.t("mutes.what_word")}</Radio>
      </Radio.Group>
      <p className="mute-dialog__description">
        {polyglot.t(getMuteDescriptionKey(byWord, everySource))}
      </p>
      {byWord && (
        <Input
          aria-label={polyglot.t("mutes.word_label")}
          className="mute-dialog__word"
          enterKeyHint="done"
          maxLength={80}
          placeholder={polyglot.t("mutes.word_placeholder")}
          value={text}
          onChange={setText}
          // On a phone this puts the keyboard away, which uncovers the preview.
          onPressEnter={(event) => event.target.blur()}
        />
      )}
      {byWord && (
        <>
          <p className="mute-dialog__where-label">{polyglot.t("mutes.where_label")}</p>
          <Radio.Group
            aria-label={polyglot.t("mutes.where_label")}
            className="mute-picker mute-dialog__where"
            type="button"
            value={where}
            onChange={setWhere}
          >
            <Radio value={WHERE_THIS}>{polyglot.t("mutes.where_this")}</Radio>
            <Radio value={WHERE_ALL}>{polyglot.t("mutes.where_all")}</Radio>
          </Radio.Group>
        </>
      )}
      <MuteDurationPicker value={duration} onChange={setDuration} />
      {byWord && source && <MutePreview feedId={everySource ? null : source.id} term={term} />}
    </AccessibleModal>
  )
}

export default MuteSourceDialog

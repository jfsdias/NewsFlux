import { Button, Input, Message, Typography } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import MuteDurationPicker from "@/components/Mutes/MuteDurationPicker"
import MuteList from "@/components/Mutes/MuteList"
import { polyglotState } from "@/hooks/useLanguage"
import { activeMutesState, addMuteRule, muteClockState, unmute } from "@/store/muteState"
import { DEFAULT_MUTE_DURATION, getActiveMutes, MUTE_KINDS, parseMuteTerm } from "@/utils/mutes"

import "@/components/Mutes/Mutes.css"

// Settings > Reading > Mutes: add a word or phrase, see the active mutes with their remaining
// time and unmute. Sources are muted from the entry and reader menus.
const Mutes = () => {
  const { polyglot } = useStore(polyglotState)
  const active = useStore(activeMutesState)
  const now = useStore(muteClockState)
  const [term, setTerm] = useState("")
  const [duration, setDuration] = useState(DEFAULT_MUTE_DURATION)
  const canAdd = parseMuteTerm(term) !== ""

  const handleAdd = () => {
    if (!canAdd) {
      return
    }
    addMuteRule({ kind: MUTE_KINDS.WORD, term, duration })
    Message.success(polyglot.t("mutes.added", { name: parseMuteTerm(term) }))
    setTerm("")
  }

  return (
    <SettingSection title={polyglot.t("mutes.section_title")}>
      <SettingItem
        description={polyglot.t("mutes.section_description")}
        title={polyglot.t("mutes.word_label")}
      >
        <form
          className="mute-add-form"
          onSubmit={(event) => {
            event.preventDefault()
            handleAdd()
          }}
        >
          <Input
            aria-label={polyglot.t("mutes.word_label")}
            className="mute-add-form__input"
            maxLength={80}
            placeholder={polyglot.t("mutes.word_placeholder")}
            value={term}
            onChange={setTerm}
            onPressEnter={handleAdd}
          />
          <MuteDurationPicker value={duration} onChange={setDuration} />
          <Button
            className="mute-add-form__submit"
            disabled={!canAdd}
            htmlType="submit"
            type="primary"
          >
            {polyglot.t("mutes.add")}
          </Button>
        </form>
        <Typography.Text className="mute-add-form__hint" type="secondary">
          {polyglot.t("mutes.word_hint")}
        </Typography.Text>
      </SettingItem>
      <SettingItem
        description={polyglot.t("mutes.permanent_note")}
        title={polyglot.t("mutes.active_title")}
      >
        {active.length === 0 ? (
          <Typography.Text className="mute-empty" type="secondary">
            {polyglot.t("mutes.empty")}
          </Typography.Text>
        ) : (
          <MuteList
            label={polyglot.t("mutes.active_title")}
            mutes={active}
            now={now}
            onUnmute={(mute) => unmute(mute.id)}
          />
        )}
      </SettingItem>
    </SettingSection>
  )
}

export default Mutes

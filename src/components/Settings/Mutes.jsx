import { Button, Input, Message, Select, Typography } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import MuteDurationPicker from "@/components/Mutes/MuteDurationPicker"
import MuteList from "@/components/Mutes/MuteList"
import MutePreview from "@/components/Mutes/MutePreview"
import useChoicesPlace from "@/hooks/useChoicesPlace"
import { polyglotState } from "@/hooks/useLanguage"
import { catalogFeedsState } from "@/store/dataState"
import {
  activeMutesState,
  addMuteRule,
  muteClockState,
  muteScopeState,
  unmute,
} from "@/store/muteState"
import includesIgnoreCase from "@/utils/filter"
import { DEFAULT_MUTE_DURATION, getMuteName, MUTE_KINDS, parseMuteTerm } from "@/utils/mutes"

import "@/components/Mutes/Mutes.css"

// No feed has this id.
const ALL_SOURCES = 0
// Every row of the sources is rendered: the windowed list of Arco takes them all for the same height.
const WHOLE_LIST = { threshold: null }

// Settings > Reading > Mutes: add a word or phrase, for every source or one, see the active mutes
// with their remaining time and unmute. Whole sources are muted from the entry and reader menus.
const Mutes = () => {
  const { polyglot } = useStore(polyglotState)
  const active = useStore(activeMutesState)
  const now = useStore(muteClockState)
  const feeds = useStore(catalogFeedsState)
  const scope = useStore(muteScopeState)
  const [text, setText] = useState("")
  // The source itself, not its id: were it to leave the catalog meanwhile, the word would still be
  // muted in that source only, never in all of them.
  const [feed, setFeed] = useState(null)
  const [duration, setDuration] = useState(DEFAULT_MUTE_DURATION)
  const term = parseMuteTerm(text)
  const place = useChoicesPlace()

  const handleAdd = () => {
    if (!term) {
      return
    }
    const mute = feed
      ? { kind: MUTE_KINDS.SOURCE_WORD, term, feedId: feed.id, scope, title: feed.title }
      : { kind: MUTE_KINDS.WORD, term }
    addMuteRule({ ...mute, duration })
    Message.success(polyglot.t("mutes.added", { name: getMuteName(mute, polyglot) }))
    setText("")
  }

  return (
    <SettingSection title={polyglot.t("mutes.section_title")}>
      <SettingItem
        description={`${polyglot.t("mutes.section_description")} ${place}`}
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
            value={text}
            onChange={setText}
            onPressEnter={handleAdd}
          />
          <Select
            showSearch
            aria-label={polyglot.t("mutes.where_label")}
            className="mute-add-form__source"
            disabled={!scope}
            renderFormat={() => feed?.title ?? polyglot.t("mutes.where_all")}
            triggerProps={{ className: "mute-source-select-popup" }}
            value={feed?.id ?? ALL_SOURCES}
            virtualListProps={WHOLE_LIST}
            filterOption={(inputValue, option) =>
              includesIgnoreCase(option.props.children, inputValue)
            }
            onChange={(feedId) => setFeed(feeds.find(({ id }) => id === feedId) ?? null)}
          >
            <Select.Option value={ALL_SOURCES}>{polyglot.t("mutes.where_all")}</Select.Option>
            {feeds.map(({ id, title }) => (
              <Select.Option key={id} value={id}>
                {title}
              </Select.Option>
            ))}
          </Select>
          <MuteDurationPicker value={duration} onChange={setDuration} />
          <MutePreview feedId={feed?.id} term={term} />
          <Button
            className="mute-add-form__submit"
            disabled={!term}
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

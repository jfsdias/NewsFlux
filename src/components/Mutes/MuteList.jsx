import { Button } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { getMuteRemaining, MUTE_KINDS } from "@/utils/mutes"

const REMAINING_KEYS = {
  forever: "mutes.remaining_forever",
  minutes: "mutes.remaining_minutes",
  hours: "mutes.remaining_hours",
  days: "mutes.remaining_days",
}

// Rows of mutes with their remaining time and one Unmute action. `hiddenCounts` (mute id to
// number) adds how many of the listed articles each mute hides.
const MuteList = ({ hiddenCounts, label, mutes, now, onUnmute }) => {
  const { polyglot } = useStore(polyglotState)
  return (
    <ul aria-label={label} className="mute-list">
      {mutes.map((mute) => {
        const name =
          mute.kind === MUTE_KINDS.WORD
            ? mute.term
            : mute.title || polyglot.t("mutes.source_unknown")
        const { unit, count } = getMuteRemaining(mute, now)
        return (
          <li key={mute.id} className="mute-list__item" data-mute-kind={mute.kind}>
            <div className="mute-list__text">
              <span className="mute-list__name">{name}</span>
              <span className="mute-list__meta">
                {polyglot.t(
                  mute.kind === MUTE_KINDS.WORD ? "mutes.kind_word" : "mutes.kind_source",
                )}
                {" · "}
                {polyglot.t(REMAINING_KEYS[unit], { smart_count: count })}
                {hiddenCounts?.[mute.id] > 0 &&
                  ` · ${polyglot.t("mutes.hidden_by", { smart_count: hiddenCounts[mute.id] })}`}
              </span>
            </div>
            <Button
              aria-label={polyglot.t("mutes.unmute_item", { name })}
              className="mute-list__unmute"
              onClick={() => onUnmute(mute)}
            >
              {polyglot.t("mutes.unmute")}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

export default MuteList

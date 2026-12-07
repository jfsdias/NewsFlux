import { Radio } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { MUTE_DURATIONS } from "@/utils/mutes"

const DURATION_LABEL_KEYS = {
  [MUTE_DURATIONS.DAY]: "mutes.duration_day",
  [MUTE_DURATIONS.WEEK]: "mutes.duration_week",
  [MUTE_DURATIONS.FOREVER]: "mutes.duration_forever",
}

const MuteDurationPicker = ({ value, onChange }) => {
  const { polyglot } = useStore(polyglotState)
  return (
    <Radio.Group
      aria-label={polyglot.t("mutes.duration_label")}
      className="mute-duration-picker"
      type="button"
      value={value}
      onChange={onChange}
    >
      {Object.values(MUTE_DURATIONS).map((duration) => (
        <Radio key={duration} value={duration}>
          {polyglot.t(DURATION_LABEL_KEYS[duration])}
        </Radio>
      ))}
    </Radio.Group>
  )
}

export default MuteDurationPicker

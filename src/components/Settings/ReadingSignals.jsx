import { Message, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"
import YourReading from "./YourReading"

import { probeReadingSignals } from "@/apis/reading-signals"
import { polyglotState } from "@/hooks/useLanguage"
import { learnFromReadingState, setLearnFromReading } from "@/store/readingSignalsState"

// NF-0903: opt-in learning. Turning it on first checks that the reading-signals service is
// reachable on this server; otherwise the setting stays off and nothing is sent. Resetting what was
// learned lives with the other destructive actions in Data (DataSettings).
const ReadingSignals = () => {
  const { polyglot } = useStore(polyglotState)
  const enabled = useStore(learnFromReadingState)
  const [checking, setChecking] = useState(false)

  const handleChange = async (value) => {
    if (!value) {
      setLearnFromReading(false)
      return
    }
    setChecking(true)
    try {
      if (await probeReadingSignals()) {
        setLearnFromReading(true)
      } else {
        Message.warning(polyglot.t("settings.learn_from_reading_unavailable"))
      }
    } finally {
      setChecking(false)
    }
  }

  return (
    <SettingSection title={polyglot.t("settings.section_learning")}>
      <SettingItem
        description={polyglot.t("settings.learn_from_reading_description")}
        title={polyglot.t("settings.learn_from_reading_label")}
      >
        <Switch
          aria-label={polyglot.t("settings.learn_from_reading_label")}
          checked={enabled}
          loading={checking}
          onChange={handleChange}
        />
      </SettingItem>
      <YourReading />
    </SettingSection>
  )
}

export default ReadingSignals

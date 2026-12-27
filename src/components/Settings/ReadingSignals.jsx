import { Message, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"
import YourReading from "./YourReading"

import { probeReadingSignals } from "@/apis/reading-signals"
import { polyglotState } from "@/hooks/useLanguage"
import { learnFromReadingState, setLearnFromReading } from "@/store/readingSignalsState"

// NF-0903: opt-in learning. Turning it on first checks that the reading-signals service answers;
// otherwise the setting stays off, says which of the two went wrong, and nothing is sent. Resetting what was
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
      const service = await probeReadingSignals()
      if (service === "ready") {
        setLearnFromReading(true)
      } else {
        Message.warning(
          polyglot.t(
            service === "missing"
              ? "settings.learn_from_reading_unavailable"
              : "settings.learn_from_reading_unreachable",
          ),
        )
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

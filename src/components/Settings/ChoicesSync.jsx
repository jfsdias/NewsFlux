import { Message, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import useDateLabels from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import {
  choicesSyncState,
  dismissErasedNotice,
  turnOffChoicesSync,
  turnOnChoicesSync,
} from "@/store/choicesSyncState"
import { currentDayState } from "@/store/clockState"

import "./ChoicesSync.css"

// "Choices on every device" (ADR 0006). The switch stays off unless the first exchange worked, and
// the line under it says what became of the last one.
const ChoicesSync = () => {
  const { polyglot } = useStore(polyglotState)
  const { isErased, isOn, status, syncedAt } = useStore(choicesSyncState)
  const today = useStore(currentDayState)
  const { formatDayTime } = useDateLabels()
  const [isTurningOn, setIsTurningOn] = useState(false)

  // Read here once: leaving Settings puts away the news of an erasure.
  useEffect(() => () => dismissErasedNotice(), [])

  const handleChange = async (value) => {
    if (!value) {
      turnOffChoicesSync()
      return
    }
    setIsTurningOn(true)
    try {
      const outcome = await turnOnChoicesSync()
      if (!["on", "cancelled"].includes(outcome)) {
        Message.warning(polyglot.t(`choices.${outcome}`))
      }
    } finally {
      setIsTurningOn(false)
    }
  }

  const getLine = () => {
    if (isErased) {
      return polyglot.t("choices.erased")
    }
    if (!isOn) {
      return null
    }
    return polyglot.t(`choices.${status}`, {
      time: syncedAt && formatDayTime(new Date(syncedAt).toISOString(), today),
    })
  }
  const line = getLine()

  return (
    <SettingSection
      title={polyglot.t("choices.section_title")}
      footer={
        line && (
          <p className="choices-sync-status" role="status">
            {line}
          </p>
        )
      }
    >
      <SettingItem
        description={polyglot.t("choices.description")}
        title={polyglot.t("choices.label")}
      >
        <Switch
          aria-label={polyglot.t("choices.label")}
          checked={isOn}
          loading={isTurningOn}
          onChange={handleChange}
        />
      </SettingItem>
    </SettingSection>
  )
}

export default ChoicesSync

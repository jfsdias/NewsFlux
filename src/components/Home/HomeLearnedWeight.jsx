import { Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useId } from "react"

import { learnFromReadingState } from "@/store/readingSignalsState"
import { settingsState, updateSettings } from "@/store/settingsState"

const HomeLearnedWeight = ({ polyglot }) => {
  const learning = useStore(learnFromReadingState)
  const { homeLearnedWeight } = useStore(settingsState, { keys: ["homeLearnedWeight"] })
  const label = useId()
  const help = useId()
  if (!learning) {
    return null
  }
  return (
    <div className="home-intelligence-switch">
      <div>
        <span className="home-intelligence-switch-label" id={label}>
          {polyglot.t("home_page.learned_weight")}
        </span>
        <p id={help}>{polyglot.t("home_page.learned_weight_help")}</p>
      </div>
      <Switch
        aria-describedby={help}
        aria-labelledby={label}
        checked={homeLearnedWeight}
        onChange={(next) => updateSettings({ homeLearnedWeight: next })}
      />
    </div>
  )
}

export default HomeLearnedWeight

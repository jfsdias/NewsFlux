import { Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useCallback, useId, useState } from "react"

import UndoToast from "@/components/MorningEdition/UndoToast"
import { settingsState, updateSettings } from "@/store/settingsState"

const HomeBalance = ({ polyglot }) => {
  const { homeQuietSourceDiversity: enabled } = useStore(settingsState, {
    keys: ["homeQuietSourceDiversity"],
  })
  const [previous, setPrevious] = useState(null)
  const dismiss = useCallback(() => setPrevious(null), [])
  const help = useId()
  const label = useId()
  return (
    <div className="home-balance">
      <div className="home-intelligence-switch">
        <div>
          <span className="home-intelligence-switch-label" id={label}>
            {polyglot.t("home_page.balance")}
          </span>
          <p id={help}>{polyglot.t("home_page.balance_help")}</p>
        </div>
        <Switch
          aria-describedby={help}
          aria-labelledby={label}
          checked={enabled}
          onChange={(next) => {
            setPrevious(enabled)
            updateSettings({ homeQuietSourceDiversity: next })
          }}
        />
      </div>
      <div role="status">
        <UndoToast
          polyglot={polyglot}
          toastKey={enabled}
          message={
            previous === null
              ? null
              : polyglot.t(enabled ? "home_page.balance_on" : "home_page.balance_off")
          }
          onDismiss={dismiss}
          onUndo={() => {
            updateSettings({ homeQuietSourceDiversity: previous })
            dismiss()
          }}
        />
      </div>
    </div>
  )
}
export default HomeBalance

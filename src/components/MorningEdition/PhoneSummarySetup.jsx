import { PhoneAiDownload, PhoneAiStatus } from "@/components/Settings/PhoneAiStatus"
import { openSettingsTab } from "@/hooks/useModalToggle"
import { SETTINGS_TAB_KEYS } from "@/utils/settings-navigation"

/** Phone app: closes the sheet and opens the page that decides how summaries are written. */
export const SummarySettingsButton = ({ label, onLeave }) => (
  <button
    className="summary-sheet__engine"
    type="button"
    onClick={() => {
      onLeave()
      openSettingsTab(SETTINGS_TAB_KEYS.AI_SUMMARIES)
    }}
  >
    {label}
  </button>
)

/**
 * Phone app: nothing can write this summary yet, neither the phone nor a NewsFlux address. Says why,
 * offers the download and leads to the page where both are set.
 */
const PhoneSummarySetup = ({ onLeave, polyglot }) => (
  <div className="summary-sheet__setup">
    <p className="summary-sheet__notice" role="status">
      <PhoneAiStatus polyglot={polyglot} />
    </p>
    <PhoneAiDownload polyglot={polyglot} />
    <SummarySettingsButton
      label={polyglot.t("article_intelligence.device_setup")}
      onLeave={onLeave}
    />
  </div>
)

export default PhoneSummarySetup

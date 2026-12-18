import DataSettings from "./DataSettings"
import OfflineSettings from "./OfflineSettings"
import ReadingSignals from "./ReadingSignals"

// Offline & Data: offline reading, "Your reading" (reading signals) and the Data group
// (destructive actions) last, on every layout.
const OfflineDataPage = () => (
  <>
    <OfflineSettings />
    <ReadingSignals />
    <DataSettings />
  </>
)

export default OfflineDataPage

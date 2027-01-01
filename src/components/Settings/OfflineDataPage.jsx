import ChoicesSync from "./ChoicesSync"
import DataSettings from "./DataSettings"
import OfflineSettings from "./OfflineSettings"
import ReadingSignals from "./ReadingSignals"

// Offline & Data: offline reading, "Your reading" (reading signals), "Your devices" (the choices
// they share) and the Data group (destructive actions) last, on every layout.
const OfflineDataPage = () => (
  <>
    <OfflineSettings />
    <ReadingSignals />
    <ChoicesSync />
    <DataSettings />
  </>
)

export default OfflineDataPage

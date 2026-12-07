import DataSettings from "./DataSettings"
import OfflineSettings from "./OfflineSettings"
import Reading from "./Reading"

// Reading ends with the Data group (destructive actions), on every layout.
const ReadingPage = () => (
  <>
    <Reading />
    <OfflineSettings />
    <DataSettings />
  </>
)

export default ReadingPage

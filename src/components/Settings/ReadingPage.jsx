import DataSettings from "./DataSettings"
import Mutes from "./Mutes"
import OfflineSettings from "./OfflineSettings"
import Reading from "./Reading"

// Reading ends with Mutes and the Data group (destructive actions), on every layout.
const ReadingPage = () => (
  <>
    <Reading />
    <Mutes />
    <OfflineSettings />
    <DataSettings />
  </>
)

export default ReadingPage

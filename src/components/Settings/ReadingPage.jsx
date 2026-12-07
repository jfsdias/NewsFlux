import DataSettings from "./DataSettings"
import Mutes from "./Mutes"
import Reading from "./Reading"

// Reading ends with Mutes and the Data group (destructive actions), on every layout.
const ReadingPage = () => (
  <>
    <Reading />
    <Mutes />
    <DataSettings />
  </>
)

export default ReadingPage

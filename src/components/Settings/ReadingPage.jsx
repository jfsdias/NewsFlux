import DataSettings from "./DataSettings"
import Reading from "./Reading"

// Reading ends with the Data group (destructive actions), on every layout.
const ReadingPage = () => (
  <>
    <Reading />
    <DataSettings />
  </>
)

export default ReadingPage

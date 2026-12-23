import { createContext } from "react"

const ReaderCommandsContext = createContext(
  /** @type {import("@/app-types").ReaderCommands | null} */ (null),
)

export default ReaderCommandsContext

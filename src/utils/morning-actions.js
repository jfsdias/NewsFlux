import { IconClose, IconLaunch, IconStar, IconThunderbolt } from "@arco-design/web-react/icon"

// Morning Edition's four decisions, in their fixed order, shared by the action bar and the
// desk-mode deck so the two can never drift apart: same names, same keys, same order.
const MORNING_ACTIONS = [
  { key: "skip", Icon: IconClose, shortcut: "ArrowLeft J" },
  { key: "later", Icon: IconStar, shortcut: "ArrowRight L" },
  { key: "open", Icon: IconLaunch, shortcut: "Enter O" },
  { key: "summarize", Icon: IconThunderbolt, shortcut: "S" },
]

export default MORNING_ACTIONS

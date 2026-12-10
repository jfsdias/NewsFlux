import { IconClose, IconLaunch, IconStar, IconThunderbolt } from "@arco-design/web-react/icon"
import classNames from "classnames"

const ACTIONS = [
  { key: "skip", Icon: IconClose, shortcut: "ArrowLeft J" },
  { key: "later", Icon: IconStar, shortcut: "ArrowRight L" },
  { key: "open", Icon: IconLaunch, shortcut: "Enter O" },
  { key: "summarize", Icon: IconThunderbolt, shortcut: "S" },
]

/**
 * The four decisions, always visible under the card: Skip · Later · Open · Summarize. These
 * buttons are the contract; swipes, the hold and the keys are accelerators for them.
 */
const MorningActionBar = ({ disabled, handlers, polyglot, summarizeRef }) => (
  <div
    aria-label={polyglot.t("morning_edition.actions_label")}
    className="morning-action-bar"
    role="group"
  >
    {ACTIONS.map(({ Icon, key, shortcut }) => (
      <button
        key={key}
        ref={key === "summarize" ? summarizeRef : undefined}
        aria-keyshortcuts={shortcut}
        className={classNames("morning-action", `morning-action--${key}`)}
        disabled={disabled}
        type="button"
        onClick={handlers[key]}
      >
        <Icon aria-hidden="true" className="morning-action-icon" />
        <span className="morning-action-label">{polyglot.t(`morning_edition.${key}`)}</span>
      </button>
    ))}
  </div>
)

export default MorningActionBar

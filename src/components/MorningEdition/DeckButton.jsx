import classNames from "classnames"

/**
 * One desk-mode deck action: a 32px icon, the label, and the gesture it stands for ("swipe ←").
 * The hint is visual only; the button's name is its label, as in the action bar.
 */
const DeckButton = ({ actionKey, hint, Icon, label, onClick, ref, shortcut }) => (
  <button
    ref={ref}
    aria-keyshortcuts={shortcut}
    className={classNames("morning-deck-button", `morning-deck-button--${actionKey}`)}
    type="button"
    onClick={onClick}
  >
    <Icon aria-hidden="true" className="morning-deck-icon" />
    <span className="morning-deck-label">{label}</span>
    <span aria-hidden="true" className="morning-deck-hint">
      {hint}
    </span>
  </button>
)

export default DeckButton

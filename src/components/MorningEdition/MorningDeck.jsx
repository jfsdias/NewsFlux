import DeckButton from "./DeckButton"

import MORNING_ACTIONS from "@/utils/morning-actions"

/**
 * Desk mode's control deck: the action bar's four decisions, big enough to hit without looking,
 * in the same order with the same names and keys. Open is the primary (wider) action.
 */
const MorningDeck = ({ handlers, openRef, polyglot, summarizeRef }) => (
  <div
    aria-label={polyglot.t("morning_edition.actions_label")}
    className="morning-deck"
    role="group"
  >
    {MORNING_ACTIONS.map(({ Icon, key, shortcut }) => (
      <DeckButton
        key={key}
        ref={{ open: openRef, summarize: summarizeRef }[key]}
        Icon={Icon}
        actionKey={key}
        hint={polyglot.t(`morning_edition.hint_${key}`)}
        label={polyglot.t(`morning_edition.${key}`)}
        shortcut={shortcut}
        onClick={handlers[key]}
      />
    ))}
  </div>
)

export default MorningDeck

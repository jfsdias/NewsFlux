import { IconLeft, IconRight, IconThunderbolt, IconUndo } from "@arco-design/web-react/icon"

import DeckButton from "./DeckButton"

// Desk mode's page keys, in their fixed order. Next page is the primary (wider) key. The keys
// match the app's list hotkeys (J advances, K goes back) and the arrows follow the browsing
// direction, so in RTL browsing they swap.
const deckActions = (rightToLeft) => [
  {
    key: "previous",
    label: "previous_page",
    Icon: rightToLeft ? IconRight : IconLeft,
    shortcut: `${rightToLeft ? "ArrowRight" : "ArrowLeft"} K PageUp`,
  },
  {
    key: "next",
    label: "next_page",
    Icon: rightToLeft ? IconLeft : IconRight,
    shortcut: `${rightToLeft ? "ArrowLeft" : "ArrowRight"} J PageDown`,
  },
  { key: "undo", label: "undo", Icon: IconUndo, shortcut: "Z" },
  { key: "summarize", label: "summarize", Icon: IconThunderbolt, shortcut: "S" },
]

/**
 * Desk mode's control deck: the page turns, big enough to hit without looking. Next page marks
 * the page being left as read, exactly like a turn; Undo puts the last turn back (disabled when
 * there is nothing to undo); Summarize opens the lead story's summary.
 */
const MorningDeck = ({
  canGoBack,
  canGoForward,
  canUndo,
  handlers,
  nextRef,
  polyglot,
  rightToLeft,
  summarizeRef,
}) => {
  const disabled = {
    previous: !canGoBack,
    next: !canGoForward,
    undo: !canUndo,
    summarize: !canGoForward,
  }
  return (
    <div
      aria-label={polyglot.t("morning_edition.page_actions_label")}
      className="morning-deck"
      role="group"
    >
      {deckActions(rightToLeft).map(({ Icon, key, label, shortcut }) => (
        <DeckButton
          key={key}
          ref={{ next: nextRef, summarize: summarizeRef }[key]}
          Icon={Icon}
          actionKey={key}
          disabled={disabled[key]}
          hint={polyglot.t(`morning_edition.hint_${key}`)}
          label={polyglot.t(`morning_edition.${label}`)}
          shortcut={shortcut}
          onClick={handlers[key]}
        />
      ))}
    </div>
  )
}

export default MorningDeck

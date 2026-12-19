// Automatic summaries on open were removed: a summary is made only when the reader taps
// Summarize, and that tap is the consent. Older settings may still carry the automatic-summary
// preferences; importing settings never turns them back on.
export const withoutAutomaticSummaryConsent = (settings) => ({
  ...settings,
  aiSummaryAutoOnOpen: false,
  aiSummaryAutoConsent: false,
})

// A tap on Summarize is the consent, so opening the summary sends at once: the reader's Summarize
// button, a held press, a Morning Edition card's Summarize or its S key. Nothing starts when there
// is nothing to start (a summary is already shown or on its way). A Shortcut is the one engine
// that waits: iOS opens another app only from inside a tap, so a held press (which fires while the
// finger is still down) or a sheet that opens after the tap leaves it to the sheet's own button.
export const startsSummaryOnOpen = ({ canSummarize, engine, insideTap = false, status }) =>
  canSummarize === true &&
  (status === "idle" || status === "error") &&
  (engine !== "shortcut" || insideTap === true)

// A Shortcut answer that came back by x-callback opens the summary sheet by itself when the
// reader returns to the article — but only when all of these hold: there is an answer pending for
// this very article (same entry id), it arrived after a tap in this session (`tappedAt`,
// recorded when the reader tapped Summarize to open the Shortcut), and the sheet has not already
// opened by itself for that answer (`shown`, persisted with the answer, so a reload does not
// open it again: at most once per answer). The tap is the consent; here only an answer that
// already arrived is shown, nothing is sent or opened. Any other case leaves the article as
// it was.
export const opensSummaryOnShortcutReturn = ({ results, entryId, tappedAt, shown }) => {
  if (!Number.isSafeInteger(entryId) || entryId <= 0) {
    return false
  }
  const result = results?.[entryId] ?? null
  if (!result || !Number.isFinite(result.receivedAt)) {
    return false
  }
  const shownAt = shown?.[entryId]
  if (Number.isFinite(shownAt) && shownAt >= result.receivedAt) {
    return false
  }
  return Number.isFinite(tappedAt) && result.receivedAt >= tappedAt
}

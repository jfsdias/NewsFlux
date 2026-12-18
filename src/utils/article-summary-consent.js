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

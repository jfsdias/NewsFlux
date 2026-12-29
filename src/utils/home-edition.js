// Home keeps its order while it is being read: a reload on coming back only adds the stories that
// are new at the end of Latest. An edition is that order. A new one, with the newest stories on top,
// is made only when it takes nothing from under the reader.

/**
 * How old an edition is before coming back to Home makes a new one: Miniflux looks for news every
 * quarter of an hour, so a shorter absence would mostly take away the stories just read.
 */
export const HOME_EDITION_MIN_AGE_MS = 15 * 60_000

/** An edition made from the offline copy (no `builtAt`) is old at once. */
export const isHomeEditionOld = (builtAt, now) => now - (builtAt ?? 0) >= HOME_EDITION_MIN_AGE_MS

/**
 * Whether a loaded Home replaces the edition on the screen. `asked` is a tap on Refresh or a pull;
 * otherwise Home reloaded by itself, and only a reader at the top with no story open gets a new
 * edition. An answer from the offline copy never makes one.
 *
 * @param {{
 *   asked: boolean,
 *   atTop: boolean,
 *   builtAt: number | null,
 *   isOffline: boolean,
 *   isReading: boolean,
 *   now: number,
 * }} state
 */
export const isNewHomeEditionDue = ({ asked, atTop, builtAt, isOffline, isReading, now }) =>
  !isOffline && (asked || (atTop && !isReading && isHomeEditionOld(builtAt, now)))

/** What tells how tall each bar is while it is pinned (PinnedListName.jsx). */
const measures = new WeakMap()

/**
 * @param {Element} bar - The bar with the list's pills.
 * @param {() => number} measure - Its height while pinned, whether it is pinned now or not.
 * @returns {() => void} Forgets it.
 */
export const setPinnedBarMeasure = (bar, measure) => {
  measures.set(bar, measure)
  return () => {
    if (measures.get(bar) === measure) {
      measures.delete(bar)
    }
  }
}

/**
 * The room the list's bar takes from the stories while it is pinned. Its present height is not
 * that: the name joins it only once its header is scrolled away, and a list that just became
 * narrower may not have fitted the name yet.
 *
 * @param {HTMLElement | null | undefined} bar - The bar with the list's pills.
 */
export const getPinnedBarHeight = (bar) => (bar && measures.get(bar)?.()) ?? bar?.offsetHeight ?? 0

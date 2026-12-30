// The cell of a rail that names its buttons (RailActionCell.css): a 44px disc over two lines of
// 14px, 2px apart. Words that do not fit a height go all together, never one by one.
export const RAIL_CELL_HEIGHT = 74

/**
 * The accessible name of a button with a word written under it: the name itself where it says the
 * word, else led by it (WCAG 2.5.3, label in name).
 *
 * @param {string} name
 * @param {string | null | undefined} word
 */
export const spokenName = (name, word) =>
  !word || name.toLowerCase().includes(word.toLowerCase()) ? name : `${word}: ${name}`

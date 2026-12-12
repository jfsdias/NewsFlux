/**
 * Where a virtualized list starts inside its scroll container, in scroll coordinates: everything
 * above its first row (the scroller's top padding, a header, a notice). The virtualizer needs it
 * to tell which rows are on screen; without it, it treats scrollTop as a position inside the list
 * and drops rows that are still visible below the header.
 *
 * @param {{ listTop: number, scrollerTop: number, scrollerClientTop?: number, scrollTop: number }} params
 *   `listTop` and `scrollerTop` are viewport positions (getBoundingClientRect().top);
 *   `scrollerClientTop` is the scroller's top border, which scroll coordinates start below.
 * @returns {number} Whole pixels, never negative.
 */
const getListStartMargin = ({ listTop, scrollerClientTop = 0, scrollerTop, scrollTop }) =>
  Math.max(0, Math.round(listTop - scrollerTop - scrollerClientTop + scrollTop))

export default getListStartMargin

/**
 * Reading progress through the article body (not the whole page): 0 at the top of the article and
 * 1 once the end of the body has reached the bottom edge of the viewport, so the end-of-article
 * blocks below it do not count. Pure so it can be unit tested without a DOM.
 */

// A body shorter than this many viewports gives no useful progress, so the bar stays hidden.
export const SHORT_ARTICLE_VIEWPORTS = 1.5

const clamp01 = (value) => Math.min(1, Math.max(0, value))

const isPositiveFinite = (value) => Number.isFinite(value) && value > 0

/**
 * @param {{ bodyHeight: number, viewportHeight: number }} metrics
 * @returns {boolean}
 */
export const isShortArticle = ({ bodyHeight, viewportHeight }) =>
  !isPositiveFinite(bodyHeight) ||
  !isPositiveFinite(viewportHeight) ||
  bodyHeight < viewportHeight * SHORT_ARTICLE_VIEWPORTS

/**
 * @param {{ bodyTop: number, bodyHeight: number, scrollTop: number, viewportHeight: number }} metrics
 *   `bodyTop` is the body's offset from the top of the scrollable content.
 * @returns {number} Progress between 0 and 1; 0 when the metrics are not usable.
 */
export const computeReadingProgress = ({ bodyHeight, bodyTop, scrollTop, viewportHeight }) => {
  if (
    !isPositiveFinite(bodyHeight) ||
    !isPositiveFinite(viewportHeight) ||
    !Number.isFinite(bodyTop) ||
    !Number.isFinite(scrollTop)
  ) {
    return 0
  }
  const range = bodyTop + bodyHeight - viewportHeight
  return range > 0 ? clamp01(scrollTop / range) : 1
}

/**
 * The metrics of the two functions above, measured on the page.
 *
 * @param {Element} scroller
 * @param {HTMLElement} body
 */
export const readArticleMetrics = (scroller, body) => ({
  bodyHeight: body.offsetHeight,
  bodyTop:
    body.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop,
  scrollTop: scroller.scrollTop,
  viewportHeight: scroller.clientHeight,
})

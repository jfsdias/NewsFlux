// Free picture above and below the large Play, in px.
const GAP = 4

/**
 * Where the middle of a video's large Play goes, in px from the top of the player: the middle of the
 * picture or, when the rows of controls reach that far, the middle of what they leave free. `null`
 * when they leave too little: the rows have a Play of their own.
 *
 * @param {{ free: number, height: number, size: number }} room `free`: from the top of the player to
 *   the rows; `height`: of the player; `size`: of the button.
 */
export const getBigPlayMiddle = ({ free, height, size }) => {
  if ((height + size) / 2 + GAP <= free) {
    return height / 2
  }
  return size + GAP * 2 <= free ? free / 2 : null
}

/**
 * Keeps the large Play out from under the controls, however many rows they take: how many buttons
 * there are depends on what the browser and the video can do (captions, AirPlay, picture in picture).
 *
 * @param {HTMLElement} container Plyr's own container.
 * @returns {() => void} Stops keeping it.
 */
export const keepBigPlayClear = (container) => {
  const button = /** @type {HTMLElement | null} */ (
    container.querySelector(".plyr__control--overlaid")
  )
  const controls = /** @type {HTMLElement | null} */ (container.querySelector(".plyr__controls"))
  if (!button || !controls || typeof ResizeObserver !== "function") {
    return () => {}
  }
  const place = () => {
    const middle = getBigPlayMiddle({
      free: controls.offsetTop,
      height: container.clientHeight,
      size: button.offsetHeight,
    })
    button.toggleAttribute("data-no-room", middle === null)
    button.style.top = middle === null ? "" : `${middle}px`
  }
  const observer = new ResizeObserver(place)
  observer.observe(container)
  observer.observe(controls, { box: "border-box" })
  return () => observer.disconnect()
}

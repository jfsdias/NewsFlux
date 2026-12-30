// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import { findNearestScrollableAncestor } from "./near-viewport-activation.js"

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

/** Between the menu and its button, and between the menu and the top of the screen, in px. */
const MENU_GAP = 18

/**
 * Fits what a video's player shows to its room, which depends on what the browser and the video can
 * do (captions, AirPlay, picture in picture) and on where the player is on the screen: the large Play
 * keeps out from under the controls, however many rows they take, and the menu of the settings opens
 * no higher than the top of the story (`--player-menu-room`, PlyrPlayer.css).
 *
 * @param {HTMLElement} container Plyr's own container.
 * @returns {() => void} Stops keeping them.
 */
export const keepPlayerFit = (container) => {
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

  const menuButton = controls.querySelector('.plyr__menu > [data-plyr="settings"]')
  const measureMenuRoom = ({ currentTarget: opener }) => {
    const top = findNearestScrollableAncestor(container)?.getBoundingClientRect().top ?? 0
    const room = opener.getBoundingClientRect().top - Math.max(0, top) - MENU_GAP
    container.style.setProperty("--player-menu-room", `${Math.floor(room)}px`)
  }
  // Before Plyr opens it.
  menuButton?.addEventListener("click", measureMenuRoom, { capture: true })
  return () => {
    observer.disconnect()
    menuButton?.removeEventListener("click", measureMenuRoom, { capture: true })
  }
}

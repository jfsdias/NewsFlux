import icons from "./player-icons.svg?raw"

const HOLDER_ID = "player-icons"

/**
 * Puts the drawings of the player's buttons in the page, once. Plyr would ask its own site for them,
 * and a device that never reached that site (blocked in the network, or offline) had every button
 * empty.
 */
const addPlayerIcons = () => {
  if (document.querySelector(`#${HOLDER_ID}`)) {
    return
  }

  const { documentElement } = new DOMParser().parseFromString(icons, "image/svg+xml")
  const holder = document.createElement("div")
  holder.id = HOLDER_ID
  holder.hidden = true
  holder.append(document.importNode(documentElement, true))
  document.body.append(holder)
}

export default addPlayerIcons

import { closeTopLayer } from "@/platform/back"
import { isEntryDetailPath } from "@/utils/url"

const SELECTION = ".article-selection-controls"
// The photo fades out for a moment after it closed.
const LEAVING_PHOTO = ".yarl__portal:not(.yarl__portal_open)"

let undoing = false

/** While true the address is, for an instant, the page that Back asked for and will not get. */
export const isStepBeingUndone = () => undoing

// Beside an open story the list keeps its selection, and Back leaves the story. What is open is closed
// with Escape, which the reader takes too: there the key stops at the selection, and Back goes back.
const closeOver = (pathname) => {
  const keepFromReader = (event) => {
    if (event.target.matches?.(SELECTION) && isEntryDetailPath(pathname)) {
      event.stopPropagation()
    }
  }
  globalThis.addEventListener("keydown", keepFromReader, { capture: true })
  try {
    return closeTopLayer()
  } finally {
    globalThis.removeEventListener("keydown", keepFromReader, { capture: true })
  }
}

const isSamePage = (a, b) => a.pathname === b.pathname && a.search === b.search
// Every entry that the browser made has the router's default key: the place tells those apart.
const isSameEntry = (a, b) => a.key === b.key && a.hash === b.hash

// The router undoes a step by the numbers of the two entries. One that the browser made, for a link
// to a place of the same page, has none: from there or to there it would count wrong, and leave the
// page or load the app again.
const canUndo = ({ hash, key }) =>
  Number.isInteger(globalThis.history.state?.idx) && !(key === "default" && hash)

/**
 * Back (Android's gesture, the iPhone's edge swipe, a browser's button) closes what is open over the
 * page before it leaves the page. For the router's blocker: true when something closed, and then the
 * router undoes the step. Only steps in the history are answered; links and actions go on as always.
 *
 * The full-screen photo and the Settings sheet of the open book have an entry of their own, which
 * keeps the page's key: a step from one of those is theirs.
 */
const backClosesLayer = ({ currentLocation, historyAction, nextLocation }) => {
  if (
    historyAction !== "POP" ||
    isSameEntry(currentLocation, nextLocation) ||
    document.querySelector(LEAVING_PHOTO)
  ) {
    return false
  }
  if (isSamePage(currentLocation, nextLocation)) {
    // From one place of the story to another: the page stays anyway, with nothing to undo.
    closeOver(currentLocation.pathname)
    return false
  }
  if (!canUndo(currentLocation) || !closeOver(currentLocation.pathname)) {
    return false
  }
  undoing = true
  // The next step is the router's own, to where the page was.
  globalThis.addEventListener(
    "popstate",
    () => {
      undoing = false
    },
    { once: true },
  )
  return true
}

export default backClosesLayer

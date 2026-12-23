// Android's Back belongs first to what is open over the page: a menu, a sheet, a dialog, the photo
// viewer, a selection of stories. All of them already close on Escape or on a tap outside.
const POPUPS = ".arco-trigger:not(.arco-tooltip)"
const SELECTION = ".article-selection-controls"
const LAYERS = `${POPUPS}, .arco-modal-wrapper, .arco-drawer, [role="dialog"], .yarl__portal_open, ${SELECTION}`

const isShown = (element) => element.checkVisibility?.({ visibilityProperty: true }) ?? true

/** What Back closes now: the last one opened, or null when only the page is left. */
const topLayer = (root = document) =>
  [...root.querySelectorAll(LAYERS)].findLast((layer) => isShown(layer)) ?? null

/** False when Back still has to go to the previous page. */
export const closeTopLayer = (root = document) => {
  const layer = topLayer(root)
  if (!layer) {
    return false
  }
  if (layer.matches(POPUPS)) {
    root.documentElement.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    return true
  }
  // Not the focused field: a select keeps Escape for itself.
  const target = layer.querySelector(".arco-modal-content, .yarl__container") ?? layer
  const ignored = target.dispatchEvent(
    new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      code: "Escape",
      key: "Escape",
      keyCode: 27,
    }),
  )
  // Beside an open story the list keeps its selection: there Back leaves the story.
  return !(ignored && layer.matches(SELECTION))
}

/**
 * With nothing left to close or to go back to, the gesture belongs to the system, which shows the
 * Home screen behind the app while the finger moves: `takeBack` hears whether the app still wants it.
 * The sheets push their own entry without the router; what opens over the page does so after a tap or
 * a focus change, some frames later.
 */
export const leaveLastBackToSystem = (takeBack) => {
  /** @type {boolean | null} */
  let ours = null
  const update = () => {
    const next = history.state?.idx > 0 || topLayer() !== null
    if (next !== ours) {
      ours = next
      takeBack(next)
    }
  }
  for (const name of ["pushState", "replaceState"]) {
    const original = history[name].bind(history)
    history[name] = (...entry) => {
      original(...entry)
      update()
    }
  }
  globalThis.addEventListener("popstate", update)
  let timers = []
  const updateSoon = () => {
    for (const timer of timers) {
      clearTimeout(timer)
    }
    timers = [50, 500].map((delay) => setTimeout(update, delay))
  }
  for (const name of ["click", "contextmenu", "focusin"]) {
    document.addEventListener(name, updateSoon, { capture: true, passive: true })
  }
  update()
}

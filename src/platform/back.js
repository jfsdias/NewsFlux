// Android's Back belongs first to what is open over the page: a menu, a sheet, a dialog, the photo
// viewer, a selection of stories. All of them already close on Escape or on a tap outside.
const POPUPS = ".arco-trigger:not(.arco-tooltip)"
const SELECTION = ".article-selection-controls"
const LAYERS = `${POPUPS}, .arco-modal-wrapper, .arco-drawer, [role="dialog"], .yarl__portal_open, ${SELECTION}`

const isShown = (element) => element.checkVisibility?.({ visibilityProperty: true }) ?? true

/** What Back closes now: the last one opened, or null when only the page is left. */
export const topLayer = (root = document) =>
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

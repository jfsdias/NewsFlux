import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { default: backClosesLayer, isStepBeingUndone } = await dom.load(
  "/src/utils/back-closes-layer.js",
)

const PAGES = {
  story: { key: "story", pathname: "/all/entry/1", search: "", hash: "" },
  // The entry of a link inside the story is the browser's: the router gives it its default key.
  place: { key: "default", pathname: "/all/entry/1", search: "", hash: "#note" },
  nextPlace: { key: "default", pathname: "/all/entry/1", search: "", hash: "#source" },
  list: { key: "list", pathname: "/all", search: "", hash: "" },
  home: { key: "default", pathname: "/", search: "", hash: "" },
}
const step = (historyAction, from = "story", to = "list") => ({
  currentLocation: PAGES[from],
  historyAction,
  nextLocation: PAGES[to],
})
let closed
const countClosing = () => {
  closed += 1
}

beforeEach(() => {
  closed = 0
  history.replaceState({ idx: 1 }, "")
  document.body.innerHTML = '<div class="arco-trigger mobile-action-menu"></div>'
  document.addEventListener("mousedown", countClosing)
})
afterEach(() => {
  document.removeEventListener("mousedown", countClosing)
  globalThis.dispatchEvent(new Event("popstate"))
  document.body.replaceChildren()
})
after(dom.close)

test("Back closes what is open and asks for the step to be undone", () => {
  assert.equal(backClosesLayer(step("POP")), true)
  assert.equal(closed, 1)
  assert.equal(isStepBeingUndone(), true)
  // The router's own step, back to where the page was.
  globalThis.dispatchEvent(new Event("popstate"))
  assert.equal(isStepBeingUndone(), false)
})

test("a link or an action from the open layer goes on, and the layer closes itself", () => {
  assert.equal(backClosesLayer(step("PUSH")), false)
  assert.equal(backClosesLayer(step("REPLACE")), false)
  assert.equal(closed, 0)
})

test("a step inside the page belongs to the photo or to the Settings sheet", () => {
  assert.equal(backClosesLayer(step("POP", "story", "story")), false)
  assert.equal(closed, 0)
})

test("with only the page left, or to an entry the router did not number, Back goes back", () => {
  history.replaceState(null, "")
  assert.equal(backClosesLayer(step("POP")), false)
  assert.equal(closed, 0)
  history.replaceState({ idx: 1 }, "")
  document.body.replaceChildren()
  assert.equal(backClosesLayer(step("POP")), false)
  assert.equal(isStepBeingUndone(), false)
})

test("beside an open story the list keeps its selection, and the reader hears nothing", () => {
  const heard = []
  const listen = ({ key }) => heard.push(key)
  document.body.innerHTML = '<div class="article-selection-controls"></div>'
  document.addEventListener("keydown", listen)
  assert.equal(backClosesLayer(step("POP")), false)
  assert.deepEqual(heard, [])
  // In the list alone the selection hears it and closes.
  document.addEventListener("keydown", (event) => event.preventDefault(), { once: true })
  assert.equal(backClosesLayer(step("POP", "list", "home")), true)
  assert.deepEqual(heard, ["Escape"])
  document.removeEventListener("keydown", listen)
})

test("a photo that is already fading out does not take a second Back", () => {
  document.body.innerHTML = '<div class="yarl__portal" role="dialog"></div>'
  assert.equal(backClosesLayer(step("POP")), false)
  document.querySelector(".yarl__portal").classList.add("yarl__portal_open")
  assert.equal(backClosesLayer(step("POP")), true)
})

test("between two places of the story what is open closes, and the step stands", () => {
  assert.equal(backClosesLayer(step("POP", "place", "story")), false)
  assert.equal(closed, 1)
  // After two links in a row both entries have the default key.
  assert.equal(backClosesLayer(step("POP", "nextPlace", "place")), false)
  assert.equal(closed, 2)
  assert.equal(isStepBeingUndone(), false)
})

test("from an entry the router did not number the step is never undone", () => {
  assert.equal(backClosesLayer(step("POP", "place", "list")), false)
  assert.equal(closed, 0)
  // The first page of the visit has the same key and a number.
  assert.equal(backClosesLayer(step("POP", "home", "list")), true)
})

import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { default: backClosesLayer, isStepBeingUndone } = await dom.load(
  "/src/utils/back-closes-layer.js",
)

const step = (historyAction, from = "story", to = "list") => ({
  currentLocation: { key: from, pathname: "/all/entry/1" },
  historyAction,
  nextLocation: { key: to },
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
  const list = step("POP", "list", "home")
  list.currentLocation.pathname = "/all"
  document.addEventListener("keydown", (event) => event.preventDefault(), { once: true })
  assert.equal(backClosesLayer(list), true)
  assert.deepEqual(heard, ["Escape"])
  document.removeEventListener("keydown", listen)
})

test("a photo that is already fading out does not take a second Back", () => {
  document.body.innerHTML = '<div class="yarl__portal" role="dialog"></div>'
  assert.equal(backClosesLayer(step("POP")), false)
  document.querySelector(".yarl__portal").classList.add("yarl__portal_open")
  assert.equal(backClosesLayer(step("POP")), true)
})

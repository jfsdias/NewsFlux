import assert from "node:assert/strict"
import test, { afterEach } from "node:test"

// eslint-disable-next-line import/extensions -- Native ESM tests need the extension.
import { keepOwnTab, keepOwnTabLink, TAB_TOP_EVENT, tapOwnTab } from "./tab-navigation.js"

// The window's events, which Node does not have.
const bus = new EventTarget()
for (const method of ["addEventListener", "removeEventListener", "dispatchEvent"]) {
  globalThis[method] = bus[method].bind(bus)
}

let taps = 0
const takeTap = (event) => {
  taps += 1
  event.preventDefault()
}
const listOnScreen = () => globalThis.addEventListener(TAB_TOP_EVENT, takeTap)
const click = (keys) => {
  const event = { ...keys, prevented: false }
  event.preventDefault = () => {
    event.prevented = true
  }
  return event
}
// A click on a link of the sidebar: whether it was kept from opening.
const keptFromOpening = (pathname, origin = "https://app.invalid") => {
  const event = click({ target: { closest: () => ({ origin, pathname }) } })
  keepOwnTabLink(event)
  return event.prevented
}

afterEach(() => {
  globalThis.removeEventListener(TAB_TOP_EVENT, takeTap)
  taps = 0
})

test("on a destination's own page a tap on its tab is the list's, and goes nowhere", () => {
  listOnScreen()
  assert.equal(tapOwnTab("/today", "/today"), true)
  assert.equal(taps, 1)
})

test("with a story open, below the destination or on another tab, the tap goes there", () => {
  listOnScreen()
  assert.equal(tapOwnTab("/today/entry/3", "/today"), false)
  assert.equal(tapOwnTab("/feed/21", "/sources"), false)
  assert.equal(tapOwnTab("/all", "/today"), false)
  assert.equal(taps, 0)
})

test("a page with no list of stories lets the tap be as before", () => {
  assert.equal(tapOwnTab("/discover", "/discover"), false)
})

test("a link of the own tab is not followed, unless the click opens it elsewhere", () => {
  listOnScreen()
  const plain = click()
  keepOwnTab(plain, "/all", "/all")
  assert.equal(plain.prevented, true)
  const elsewhere = click({ metaKey: true })
  keepOwnTab(elsewhere, "/all", "/all")
  assert.equal(elsewhere.prevented, false)
})

test("in the sidebar only a link of the page on screen is kept from opening", () => {
  globalThis.location = { origin: "https://app.invalid", pathname: "/all" }
  listOnScreen()
  assert.equal(keptFromOpening("/all"), true)
  assert.equal(keptFromOpening("/today"), false)
  assert.equal(keptFromOpening("/all", "https://elsewhere.invalid"), false)
  delete globalThis.location
})

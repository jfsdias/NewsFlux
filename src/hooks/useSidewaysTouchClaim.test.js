import assert from "node:assert/strict"
import test, { after } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom
Object.defineProperty(globalThis.navigator, "userAgentData", {
  configurable: true,
  value: { mobile: true },
})

const { default: useSidewaysTouchClaim } = await dom.load("/src/hooks/useSidewaysTouchClaim.js")
const { Dropdown, Menu } = await dom.load("@arco-design/web-react")

after(() => dom.close())

// How many listeners of each type the node holds, from now on.
const countListeners = (node) => {
  const counts = { touchmove: 0 }
  for (const [method, step] of [
    ["addEventListener", 1],
    ["removeEventListener", -1],
  ]) {
    const original = node[method].bind(node)
    node[method] = (type, ...rest) => {
      counts[type] = (counts[type] ?? 0) + step
      return original(type, ...rest)
    }
  }
  return counts
}

const Row = ({ enabled, label, outerRef }) => {
  const ref = useSidewaysTouchClaim({ enabled, ref: outerRef })
  return createElement(
    Dropdown,
    { droplist: createElement(Menu), trigger: "contextMenu" },
    createElement("div", { "data-row": "", ref }, label),
  )
}

test("a row under Arco's Dropdown keeps one set of listeners however often it renders", async () => {
  let shown = null
  const outerRef = (node) => {
    shown = node
  }
  const view = await render(createElement(Row, { enabled: false, label: "0", outerRef }))
  const row = view.container.querySelector("[data-row]")
  const counts = countListeners(row)
  for (let turn = 1; turn <= 20; turn += 1) {
    await act(() =>
      view.rerender(createElement(Row, { enabled: true, label: `${turn}`, outerRef })),
    )
  }
  assert.equal(row.textContent, "20")
  assert.equal(counts.touchmove, 1)
  assert.equal(shown, row)

  // Turned off (the row menu is open, say), it lets go of the touch.
  await act(() => view.rerender(createElement(Row, { enabled: false, label: "off", outerRef })))
  assert.equal(counts.touchmove, 0)

  await act(() => view.rerender(createElement(Row, { enabled: true, label: "on", outerRef })))
  assert.equal(counts.touchmove, 1)
  await view.unmount()
  assert.equal(counts.touchmove, 0)
  assert.equal(shown, null)
})

test("a row that renders while it is being swiped keeps cancelling that touch", async () => {
  const view = await render(createElement(Row, { enabled: true, label: "0" }))
  const row = view.container.querySelector("[data-row]")
  const send = (type, x, y) => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    event.touches = [{ clientX: x, clientY: y }]
    row.dispatchEvent(event)
    return event.defaultPrevented
  }
  send("touchstart", 200, 100)
  assert.equal(send("touchmove", 188, 101), true)
  for (let turn = 1; turn <= 3; turn += 1) {
    await act(() => view.rerender(createElement(Row, { enabled: true, label: `${turn}` })))
    assert.equal(send("touchmove", 188 - turn * 20, 101), true)
  }
  // The next touch is decided afresh.
  send("touchstart", 200, 100)
  assert.equal(send("touchmove", 201, 120), false)
  await act(() => view.rerender(createElement(Row, { enabled: true, label: "4" })))
  assert.equal(send("touchmove", 120, 121), false)
  await view.unmount()
})

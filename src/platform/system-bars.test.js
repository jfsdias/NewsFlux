import assert from "node:assert/strict"
import test, { after } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { connectBridge } = await dom.load("/src/platform/bridge.js")
const { default: followPage } = await dom.load("/src/platform/system-bars.js")
after(dom.close)

const page = document.documentElement
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
const paint = async (color, scrim) => {
  page.style.setProperty("--app-status-bar-background", color)
  page.dataset.statusScrim = scrim
  await settled()
}

test("the phone's bars wear the page's colour, told once per change", async () => {
  const sent = []
  connectBridge({ setAppearance: async (options) => sent.push(options) })
  await paint("#0f0f10", "off")
  followPage()
  assert.deepEqual(sent, [{ dark: true, background: "#0f0f10" }])

  page.style.setProperty("--something-else", "1px")
  await settled()
  assert.equal(sent.length, 1)

  await paint("#F4ECD8", "on")
  assert.deepEqual(sent.at(-1), { dark: false, background: "#f4ecd8" })
  // The build shortens colours; the phone reads only the long form.
  await paint("#000", "off")
  assert.deepEqual(sent.at(-1), { dark: true, background: "#000000" })
  assert.equal(sent.length, 3)
})

test("a colour the phone cannot read is left out, the icons still follow", async () => {
  const sent = []
  connectBridge({ setAppearance: async (options) => sent.push(options) })
  await paint("rgb(1 2 3)", "on")
  assert.deepEqual(sent.at(-1), { dark: false })
})

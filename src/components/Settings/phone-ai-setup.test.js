/* eslint-disable unicorn/filename-case -- sits beside the PascalCase components it serves. */
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import process from "node:process"
import test, { after, afterEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

// The phone app of a reader who pasted an API key and gave no NewsFlux address, on a phone that has not got its AI yet:
// the AI used to vanish from the whole app there, with nothing said.
process.env.VITE_ARTICLE_INTELLIGENCE_ENABLED = "1"
const dom = await createDomHarness({ mode: "native" })
const { act, createElement, render } = dom

const { default: AiSummariesPage } = await dom.load("/src/components/Settings/AiSummariesPage.jsx")
const { default: TroubleRecord } = await dom.load("/src/components/Settings/TroubleRecord.jsx")
const { connectBridge } = await dom.load("/src/platform/bridge.js")
const { default: PhoneSummarySetup } = await dom.load(
  "/src/components/MorningEdition/PhoneSummarySetup.jsx",
)
const { closeSettings, default: useModalToggle } = await dom.load("/src/hooks/useModalToggle.js")
const { polyglotState } = await dom.load("/src/hooks/useLanguage.js")
const { default: useDiscoverAvailable } = await dom.load("/src/hooks/useDiscoverAvailable.js")
const { SUMMARY_FOCUSES } = await dom.load("/src/utils/article-intelligence-profile.js")
const { authState } = await dom.load("/src/store/authState.js")
const { readerAddressState } = await dom.load("/src/store/nativeAppState.js")
const { applyDeviceIntelligence } = await dom.load("/src/platform/device-intelligence.js")

const buttons = () =>
  [...document.querySelectorAll("button")].map((node) => node.textContent.trim())

authState.set({ server: "https://miniflux.example", token: "key", apiKeyId: null })
after(dom.close)
afterEach(async () => {
  await dom.cleanup()
  connectBridge(null)
  readerAddressState.set("")
  applyDeviceIntelligence({ reason: "NEEDS_DOWNLOAD" })
})
applyDeviceIntelligence({ reason: "NEEDS_DOWNLOAD" })

test("the summary sheet says what is missing, offers the download and follows it", async () => {
  const { polyglot } = polyglotState.get()
  await render(createElement(PhoneSummarySetup, { polyglot, onLeave() {} }))
  assert.match(document.body.textContent, /has to download its AI once/u)
  assert.deepEqual(buttons(), ["Download", "Open AI & summaries"])
  await act(async () => applyDeviceIntelligence({ reason: "PREPARING", progress: 0.4 }))
  assert.match(document.body.textContent, /downloading its AI: 40%/u)
  assert.deepEqual(buttons(), ["Open AI & summaries"])
})

// The closed phone used to show the list of categories, one tap short of the page promised.
test("the way to the settings leads to the page itself, in the closed phone too", async () => {
  const { polyglot } = polyglotState.get()
  let left = 0
  const Probe = () => {
    const { settingsCompactPage, settingsModalVisible, settingsTabsActiveTab } = useModalToggle()
    const shown = [settingsModalVisible, settingsTabsActiveTab, settingsCompactPage]
    return createElement("i", null, shown.join(" "))
  }
  const { container } = await render(
    createElement(
      "div",
      null,
      createElement(PhoneSummarySetup, { polyglot, onLeave: () => (left += 1) }),
      createElement(Probe),
    ),
  )
  const shown = () => container.querySelector("i").textContent
  const start = shown()
  const open = [...container.querySelectorAll("button")].at(-1)
  await act(async () => open.click())
  assert.equal(left, 1)
  assert.equal(shown(), "true ai-summaries ai-summaries")
  await act(async () => closeSettings())
  assert.equal(shown(), start)
})

test("AI & summaries keeps the phone's choices and asks for the address", async () => {
  const { container } = await render(createElement(AiSummariesPage))
  const text = container.textContent
  for (const shown of ["NewsFlux address", "Length", "Focus", "Summary language"]) {
    assert.ok(text.includes(shown), shown)
  }
  // Only the server has these.
  for (const hidden of ["AI model", "Structure"]) {
    assert.ok(!text.includes(hidden), hidden)
  }
  const [server, phone] = container.querySelectorAll(".summary-engine__choices input")
  assert.equal(server.disabled, true)
  assert.equal(phone.checked, true)
  // The address typed on this very page brings the server's choices at once.
  await act(async () => readerAddressState.set("https://reader.example"))
  assert.equal(server.disabled, false)
  assert.ok(container.textContent.includes("Structure"))
})

test("Discover appears as soon as the address is typed", async () => {
  const Probe = () => createElement("i", null, String(useDiscoverAvailable()))
  const { container } = await render(createElement(Probe))
  assert.equal(container.textContent, "false")
  await act(async () => readerAddressState.set("https://reader.example"))
  assert.equal(container.textContent, "true")
})

test("both phones know everything the settings let a summary favour", async () => {
  const native = new URL("../../../native/", import.meta.url)
  const swift = await readFile(new URL("ios/App/Shared/SummaryText.swift", native), "utf8")
  const kotlin = await readFile(
    new URL("android/app/src/main/java/io/github/jfsdias/newsflux/ml/SummaryText.kt", native),
    "utf8",
  )
  for (const focus of SUMMARY_FOCUSES) {
    const words = new RegExp(String.raw`${focus.toUpperCase()}\("(.+)"\)`, "u").exec(kotlin)?.[1]
    assert.ok(words, focus)
    assert.ok(swift.includes(`"${focus}"`), focus)
    assert.ok(swift.includes(`"${words}"`), words)
  }
})

test("the phone record opens newest first and shares only on a tap, then erases", async () => {
  const { polyglot } = polyglotState.get()
  const calls = []
  const record = {
    appVersion: "1.5.23",
    systemVersion: "iOS 26.0",
    notes: [
      { time: 1_767_320_510_000, area: "queue", code: "503", count: 3 },
      { time: 1_767_320_520_000, area: "widget", code: "URL-1009" },
      { time: 1_767_320_580_000, area: "queue", how: "CHANGE_WORK", code: "OK", sent: 2, kept: 1 },
      {
        time: 1_767_320_580_000,
        area: "refresh",
        how: "PERIODIC",
        code: "OK",
        sent: 0,
        kept: 0,
        count: 12,
      },
      { time: 1_767_320_580_000, area: "refresh", how: "IMMEDIATE", code: "OK", sent: 0, kept: 0 },
      { time: 1_767_320_580_000, area: "refresh", how: "PERIODIC", code: "STARTED" },
      { time: 1_767_320_580_000, area: "refresh", how: "PERIODIC", code: "503" },
    ],
  }
  connectBridge({
    getTroubleRecord: async () => ({ ...record }),
    share: async ({ text }) => calls.push(text),
    eraseTroubleRecord: async () => {
      record.notes = []
    },
  })
  const { container } = await render(createElement(TroubleRecord, { polyglot }))
  const open = container.querySelector('[aria-expanded="false"]')
  assert.match(open.textContent, /Trouble record/u)
  assert.equal(container.querySelector("ol").parentElement.hidden, true)
  assert.deepEqual(calls, [])
  await act(async () => open.click())
  const notes = [...container.querySelectorAll("li")].map(
    (note) => note.lastElementChild.textContent,
  )
  assert.deepEqual(notes, [
    "Refresh · Scheduled · The server could not do it (503)",
    "Refresh · Scheduled · Started, did not finish",
    "Refresh · Requested · Finished",
    "Refresh · Scheduled · Finished · 12 times",
    "Waiting changes · Finished · 2 sent, 1 kept",
    "Widget · No connection (URL-1009)",
    "One waiting change · The server could not do it (503) · 3 times",
  ])
  const button = (label) =>
    [...container.querySelectorAll("button")].find((node) => node.textContent === label)
  await act(async () => button("Share").click())
  assert.equal(calls.length, 1)
  assert.match(calls[0], /^NewsFlux 1\.5\.23\nSystem iOS 26\.0\n/u)
  await act(async () => button("Erase").click())
  assert.match(container.querySelector('[role="status"]').textContent, /Nothing here yet/u)
  assert.equal(container.querySelector("ol"), null)
  assert.equal(calls.length, 1)
})

test("a record that cannot be read says so, not that nothing happened", async () => {
  const { polyglot } = polyglotState.get()
  connectBridge({ getTroubleRecord: () => Promise.reject(new Error("no file")) })
  const { container } = await render(createElement(TroubleRecord, { polyglot }))
  assert.deepEqual(
    [...container.querySelectorAll('[role="status"]')].map((line) => line.textContent),
    ["Unavailable"],
  )
})

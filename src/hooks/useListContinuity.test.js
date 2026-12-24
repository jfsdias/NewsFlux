import assert from "node:assert/strict"
import test, { after, afterEach, beforeEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom

const { default: useListContinuity } = await dom.load("/src/hooks/useListContinuity.js")
const { readingContinuityState, saveReadingContinuity } = await dom.load(
  "/src/store/readingContinuityState.js",
)
const { continuityFingerprint } = await dom.load("/src/utils/continuity-fingerprint.js")

const ACCOUNT = "reader@example.test"
const SNAPSHOT = "request-key-1"
const entries = [{ id: 100 }, { id: 101 }, { id: 102 }]

// happy-dom marks no event as trusted; the hook counts only the reader's own gestures.
const trusted = (type) => {
  const event = new Event(type)
  Object.defineProperty(event, "isTrusted", { value: true })
  return event
}

// The scroll root with one row per entry. happy-dom has no layout, so the rects are set by hand.
const roots = []
const makeScrollRoot = () => {
  const node = document.createElement("div")
  for (const [index, entry] of entries.entries()) {
    const row = document.createElement("div")
    row.dataset.entryId = String(entry.id)
    row.getBoundingClientRect = () => ({
      top: 10 + index * 40,
      bottom: 50 + index * 40,
      left: 0,
      right: 420,
      width: 420,
      height: 40,
    })
    node.append(row)
  }
  node.getBoundingClientRect = () => ({
    top: 0,
    bottom: 200,
    left: 0,
    right: 420,
    width: 420,
    height: 200,
  })
  document.body.append(node)
  roots.push(node)
  return node
}

let result
const Probe = (props) => {
  result = useListContinuity(props)
  return null
}

const settle = () =>
  act(async () => {
    for (let tick = 0; tick < 10; tick += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  })

const seed = async ({ account = ACCOUNT, snapshot = SNAPSHOT, entryId = 101, offset = 5 }) => {
  saveReadingContinuity({
    account: await continuityFingerprint(account),
    kind: "list",
    scope: await continuityFingerprint(snapshot),
    entryId,
    offset,
  })
}

const mount = async (overrides = {}) => {
  const node = makeScrollRoot()
  const calls = { scrollToIndex: [], suspend: 0, resume: 0 }
  const props = {
    account: ACCOUNT,
    snapshot: SNAPSHOT,
    ready: true,
    entries,
    toVirtualIndex: (index) => index + 100,
    scrollRef: { current: node },
    scrollRootRevision: 0,
    virtualizerRef: {
      current: { scrollToIndex: (...args) => calls.scrollToIndex.push(args) },
    },
    suspendReadOnScroll: () => {
      calls.suspend += 1
    },
    resumeReadOnScroll: () => {
      calls.resume += 1
    },
    ...overrides,
  }
  const view = await render(createElement(Probe, props))
  await settle()
  return { view, calls, node }
}

after(dom.close)
afterEach(async () => {
  await dom.cleanup()
  for (const root of roots.splice(0)) {
    root.remove()
  }
})
beforeEach(() => {
  readingContinuityState.set({ version: 1, records: [] })
})

test("the saved place is offered only for the same account, scope and snapshot", async () => {
  await seed({ entryId: 102, offset: 7 })

  const same = await mount()
  assert.equal(result.canResume, true, "same account, snapshot and list: offered")
  await same.view.unmount()

  const otherSnapshot = await mount({ snapshot: "request-key-2" })
  assert.equal(result.canResume, false, "another snapshot (another scope): not offered")
  await otherSnapshot.view.unmount()

  const otherAccount = await mount({ account: "someone-else@example.test" })
  assert.equal(result.canResume, false, "another account: not offered")
  await otherAccount.view.unmount()

  const withoutEntry = await mount({ entries: [{ id: 100 }, { id: 101 }] })
  assert.equal(result.canResume, false, "the saved entry is no longer in the list: not offered")
  await withoutEntry.view.unmount()
})

test("a list left at its first story offers nothing, until newer stories push that story down", async () => {
  await seed({ entryId: 100, offset: 32 })

  const top = await mount()
  assert.equal(result.canResume, false, "the first story is where the list opens anyway")
  await top.view.unmount()

  await mount({ entries: [{ id: 99 }, ...entries] })
  assert.equal(result.canResume, true, "one story down: offered")
})

test("resume scrolls to the saved entry's index once", async () => {
  await seed({ entryId: 102, offset: 7 })
  const { view, calls } = await mount()
  assert.equal(result.canResume, true)

  await act(async () => result.resume())
  assert.deepEqual(calls.scrollToIndex, [[102, { align: "start", offset: 7 }]])
  assert.equal(calls.suspend, 1, "read-on-scroll is suspended while jumping")
  assert.equal(result.canResume, false, "the offer is spent")

  await act(async () => result.resume())
  assert.equal(calls.scrollToIndex.length, 1, "a second resume does not scroll again")
  await view.unmount()
})

test("the reader's own gesture after a resume lets the place be saved again", async () => {
  await seed({ entryId: 101, offset: 5 })
  const { node } = await mount()
  assert.equal(result.canResume, true)
  await act(async () => result.resume())
  assert.equal(result.canResume, false)

  await act(async () => node.dispatchEvent(trusted("wheel")))
  await act(async () => node.dispatchEvent(trusted("scroll")))

  const accountHash = await continuityFingerprint(ACCOUNT)
  const scopeHash = await continuityFingerprint(SNAPSHOT)
  const saved = readingContinuityState
    .get()
    .records.find(
      (record) =>
        record.kind === "list" && record.account === accountHash && record.scope === scopeHash,
    )
  assert.ok(saved, "the reader's gesture let the place be saved again")
  assert.equal(saved.entryId, 100, "the row at the top of the list was saved")
  assert.equal(saved.offset, 0)
})

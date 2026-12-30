import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { beforeEach, test } from "node:test"

import { atom } from "nanostores"

const said = []
const warned = []
let counted
let notice
globalThis.__bulkReadUndo = {
  Button: "button",
  Notification: {
    error: () => {},
    remove: () => {},
    success: ({ title }) => said.push(title),
    warning: (warning) => {
      if (warning.btn) {
        notice = { onUndo: warning.btn.props.onClick }
      } else {
        warned.push(warning.title)
      }
    },
  },
  atom,
  contentState: { get: () => ({ activeContent: null }) },
  countCopiesRead: () => counted.promise,
  dataState: {},
  getDataSessionRevision: () => 1,
  invalidateArticleList: () => {},
  listenKeys: () => {},
  resetUndoNotices: () => {},
  setActiveContent: () => {},
  showUndoNotice: (shown) => {
    notice = shown
  },
  updateEntriesStatusInBatches: async () => {},
}
const mocks = {
  "./same-story/read-copies": ["countCopiesRead"],
  "./undo-notice": ["resetUndoNotices", "showUndoNotice"],
  "@/apis": ["updateEntriesStatusInBatches"],
  "@/store/contentState": ["contentState", "invalidateArticleList", "setActiveContent"],
  "@/store/dataState": ["dataState", "getDataSessionRevision"],
  "@arco-design/web-react": ["Button", "Notification"],
  nanostores: ["atom", "listenKeys"],
}
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    mocks[specifier]
      ? {
          shortCircuit: true,
          url: `data:text/javascript,${encodeURIComponent(
            `export const { ${mocks[specifier].join(", ")} } = globalThis.__bulkReadUndo`,
          )}`,
        }
      : nextResolve(specifier === "./mark-all-read-undo" ? `${specifier}.js` : specifier, context),
})

const { showBulkReadUndo } = await import(new URL("bulk-read-undo-notice.js", import.meta.url))

const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
const show = (type) =>
  showBulkReadUndo({
    entryIds: [10],
    errorKey: "error",
    message: "marked",
    polyglot: { t: (key, { smart_count: count } = {}) => `${key} ${count}` },
    refreshCounts: async () => {},
    sessionRevision: 1,
    type,
  })

beforeEach(() => {
  said.length = 0
  warned.length = 0
  counted = {}
  counted.promise = new Promise((resolve) => {
    counted.tell = resolve
  })
})

for (const type of ["success", "warning"]) {
  test(`${type}: the copies read along are counted, unless the mark was undone meanwhile`, async () => {
    show(type)
    counted.tell(2)
    await settled()
    assert.deepEqual(said, ["actions.copies_read_too 2"])

    said.length = 0
    counted.promise = new Promise((resolve) => {
      counted.tell = resolve
    })
    show(type)
    await notice.onUndo(() => {})
    counted.tell(2)
    await settled()
    assert.deepEqual(said, [])
  })
}

test("a tap on Undo while another bulk change is saved says so, and the offer stays", async () => {
  show("success")
  const { markAllReadOperationCoordinator } = await import(
    new URL("mark-all-read-undo.js", import.meta.url)
  )
  const lease = markAllReadOperationCoordinator.acquire(1)
  assert.notEqual(lease, null)
  const offer = notice
  try {
    await offer.onUndo(() => {})
  } finally {
    markAllReadOperationCoordinator.release(lease)
  }
  assert.equal(warned.length, 1)
  assert.match(warned[0], /^actions\.undo_busy/)
  assert.equal(notice, offer)
})

test("no copy, nothing to say", async () => {
  show("success")
  counted.tell(0)
  await settled()
  assert.deepEqual(said, [])
})

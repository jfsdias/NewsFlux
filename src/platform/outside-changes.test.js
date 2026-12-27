import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { beforeEach, test } from "node:test"

const calls = []
const content = {}
globalThis.__outside = {
  acceptEntriesStatus: (entries, status) =>
    calls.push(["status", entries.map(({ id }) => id), status]),
  contentState: { get: () => content },
  getDataSessionRevision: () => 3,
  invalidateArticleList: () => calls.push(["refresh"]),
  keepOutsideChange: async (ids, updates) => {
    calls.push(["keep", ids, updates])
  },
  patchEntries: (entries, byId) => entries.map((entry) => ({ ...entry, ...byId.get(entry.id) })),
  publishEntryStatusBatchEvent: (event) => calls.push(["batch", event]),
  publishedSnapshot: () => ({ essentials: [], latest: [{ id: 9, feedId: 7, read: false }] }),
  setActiveContent: (entry) => {
    content.activeContent = entry
  },
  setEntries: (update) => {
    content.entries = update(content.entries)
  },
}
const mocks = {
  "./home-stories": ["publishedSnapshot"],
  "@/hooks/useEntryActions": ["acceptEntriesStatus"],
  "@/store/contentState": [
    "contentState",
    "invalidateArticleList",
    "setActiveContent",
    "setEntries",
  ],
  "@/store/dataState": ["getDataSessionRevision"],
  "@/utils/entry-status-mutation-events": ["publishEntryStatusBatchEvent"],
  "@/utils/fetched-content": ["patchEntries"],
  "@/utils/offline-reading": ["keepOutsideChange"],
}
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    mocks[specifier]
      ? {
          shortCircuit: true,
          url: `data:text/javascript,${encodeURIComponent(
            `export const { ${mocks[specifier].join(", ")} } = globalThis.__outside`,
          )}`,
        }
      : nextResolve(specifier, context),
})

const { default: applyOutsideChanges } = await import(
  new URL("outside-changes.js", import.meta.url)
)

beforeEach(() => {
  calls.length = 0
  content.activeContent = null
  content.entries = [{ id: 1, starred: false, status: "unread" }]
})

test("a story read in a widget is read in the lists and in the copy; one never loaded is told apart", () => {
  applyOutsideChanges({ ids: [1, 9, 404], read: true })
  assert.deepEqual(calls, [
    ["keep", [1, 9, 404], { status: "read" }],
    ["status", [1, 9], "read"],
    ["batch", { entryIds: [404], targetStatus: "read", sessionRevision: 3 }],
    ["refresh"],
  ])
})

test("a story saved outside is saved in the open article, the list and the copy", () => {
  content.activeContent = { id: 1, starred: false }
  applyOutsideChanges({ ids: [1], starred: true })
  assert.deepEqual(calls, [["keep", [1], { starred: true }]])
  assert.equal(content.activeContent.starred, true)
  assert.equal(content.entries[0].starred, true)
})

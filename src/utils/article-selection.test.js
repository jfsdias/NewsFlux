/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  claimSelectionClick,
  createArticleSelectionScopeKey,
  getSelectableArticleIds,
  getSelectedArticles,
  getSelectedUnreadIds,
  isArticleSelectionAvailable,
  reconcileArticleSelection,
  toggleArticleSelection,
} from "./article-selection.js"

const scope = {
  from: "feed",
  id: 11,
  showStatus: "unread",
  filterString: "climate",
  filterDate: new Date("2026-10-16T00:00:00.000Z"),
  showHiddenFeeds: false,
  removeDuplicates: "title",
  sessionRevision: 4,
}

const entries = [
  { id: 1, status: "unread" },
  { id: 2, status: "unread" },
  { id: 3, status: "read" },
]

test("every list of stories can be selected from, Home cannot", () => {
  assert.equal(isArticleSelectionAvailable({ from: "home" }), false)
  assert.equal(isArticleSelectionAvailable({ from: "all", homeMode: true }), false)
  assert.equal(isArticleSelectionAvailable({ from: "history" }), true)
  assert.equal(isArticleSelectionAvailable({ from: "all" }), true)
})

test("selection scope identity changes with every membership boundary", () => {
  const base = createArticleSelectionScopeKey(scope)
  const changes = [
    { from: "category", id: 5 },
    { from: "feed", id: 12 },
    { showStatus: "all" },
    { filterString: "weather" },
    { filterDate: new Date("2026-10-17T00:00:00.000Z") },
    { showHiddenFeeds: true },
    { removeDuplicates: "none" },
    { sessionRevision: 5 },
  ]

  for (const change of changes) {
    assert.notEqual(createArticleSelectionScopeKey({ ...scope, ...change }), base)
  }
})

test("sort and pagination changes do not change selection scope identity", () => {
  const base = createArticleSelectionScopeKey(scope)
  assert.equal(createArticleSelectionScopeKey({ ...scope, orderBy: "title" }), base)
  assert.equal(createArticleSelectionScopeKey({ ...scope, page: 2 }), base)
  assert.equal(createArticleSelectionScopeKey({ ...scope, offset: 100 }), base)
})

test("every loaded story can be selected, read or unread", () => {
  assert.deepEqual(getSelectableArticleIds(entries), new Set([1, 2, 3]))
  assert.deepEqual(getSelectableArticleIds([{ status: "read" }, null]), new Set())
})

test("marking as read acts on the unread stories of the selection only", () => {
  assert.deepEqual(getSelectedUnreadIds(new Set([3, 2]), entries), [2])
  assert.deepEqual(getSelectedUnreadIds(new Set([3]), entries), [])
  assert.deepEqual(getSelectedUnreadIds(new Set([999]), entries), [])
})

test("the selected stories come in the order of the list, not of the taps", () => {
  assert.deepEqual(
    getSelectedArticles(new Set([3, 1, 999]), entries).map(({ id }) => id),
    [1, 3],
  )
})

test("selection can select one, multiple, and unselect one without touching other IDs", () => {
  const eligible = getSelectableArticleIds(entries)
  let selected = new Set()
  selected = toggleArticleSelection(selected, 1, eligible)
  assert.deepEqual(selected, new Set([1]))
  selected = toggleArticleSelection(selected, 2, eligible)
  assert.deepEqual(selected, new Set([1, 2]))
  selected = toggleArticleSelection(selected, 1, eligible)
  assert.deepEqual(selected, new Set([2]))
})

test("a story that is not loaded cannot be added to the selection", () => {
  const eligible = getSelectableArticleIds(entries)
  assert.deepEqual(toggleArticleSelection(new Set(), 999, eligible), new Set())
})

test("selection survives a virtualizer row unmount while its entry remains loaded", () => {
  const selected = new Set([2])
  const viewportRows = [{ id: 1, status: "unread" }]
  const loadedFilteredEntries = entries

  assert.deepEqual(reconcileArticleSelection(selected, loadedFilteredEntries), new Set([2]))
  assert.equal(
    viewportRows.some(({ id }) => selected.has(id)),
    false,
  )
})

test("load more preserves existing selection and leaves new IDs unselected", () => {
  const selected = new Set([1])
  const appendedEntries = [...entries, { id: 4, status: "unread" }]

  assert.deepEqual(reconcileArticleSelection(selected, appendedEntries), new Set([1]))
  assert.equal(reconcileArticleSelection(selected, appendedEntries).has(4), false)
})

test("a refresh removes the stories that left the list and keeps the ones that became read", () => {
  const selected = new Set([1, 2, 3])
  const refreshedEntries = [
    { id: 1, status: "unread" },
    { id: 2, status: "read" },
    { id: 4, status: "unread" },
  ]

  assert.deepEqual(reconcileArticleSelection(selected, refreshedEntries), new Set([1, 2]))
})

const click = (init) => {
  const event = { defaultPrevented: false, ...init }
  event.preventDefault = () => {
    event.defaultPrevented = true
  }
  return event
}

test("a plain click selects; a click with a modifier, or one already handled, is left alone", () => {
  const plain = click()
  assert.equal(claimSelectionClick(plain), true)
  assert.equal(plain.defaultPrevented, true)
  for (const key of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
    const modified = click({ [key]: true })
    assert.equal(claimSelectionClick(modified), false)
    assert.equal(modified.defaultPrevented, false)
  }
  // The end of a long press: the menu is open, the row stays as it was.
  assert.equal(claimSelectionClick(click({ defaultPrevented: true })), false)
})

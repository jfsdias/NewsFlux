import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions -- Node's direct unit runner requires the extension
import countLeftColumnFolders from "./sources-columns.js"

const closed = (count) => Array.from({ length: count }, () => 1)

test("the cut makes both pages closest in height, the header counting as three rows", () => {
  // 3 + 1 on the left against 3 on the right.
  assert.equal(countLeftColumnFolders({ folderRows: closed(4) }), 1)
  // 3 + 2 against 5.
  assert.equal(countLeftColumnFolders({ folderRows: closed(7) }), 2)
  // 3 + 6 against 9.
  assert.equal(countLeftColumnFolders({ folderRows: closed(15) }), 6)
})

test("a tie gives the left page the extra folder", () => {
  // Two folders: 5 rows against 6. Three folders: 6 against 5.
  assert.equal(countLeftColumnFolders({ folderRows: closed(8) }), 3)
})

test("attention and saved views take rows of the left page", () => {
  // 3 + (1 + 1) = 5 rows before the first folder.
  assert.equal(countLeftColumnFolders({ folderRows: closed(9), savedViews: 1 }), 2)
  assert.equal(countLeftColumnFolders({ folderRows: closed(14), attentionCards: 1 }), 4)
})

test("at least one folder stays on the left, unless attention is on show", () => {
  assert.equal(countLeftColumnFolders({ folderRows: closed(2), savedViews: 6 }), 1)
  assert.equal(countLeftColumnFolders({ folderRows: closed(2), attentionCards: 2 }), 0)
  assert.equal(countLeftColumnFolders({ folderRows: closed(1) }), 1)
})

test("while filtering a folder is as tall as itself and its sources", () => {
  // 3 + 10 against 2 + 2 + 2: the one tall folder fills the left page.
  assert.equal(countLeftColumnFolders({ folderRows: [10, 2, 2, 2] }), 1)
  assert.equal(countLeftColumnFolders({ folderRows: [2, 2, 2, 10] }), 3)
})

test("no folder, no column", () => {
  assert.equal(countLeftColumnFolders({ folderRows: [] }), 0)
})

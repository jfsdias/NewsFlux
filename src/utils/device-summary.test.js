/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import deviceSummaryBlocks from "./device-summary.js"

test("the phone's plain text becomes paragraphs and key points", () => {
  assert.deepEqual(
    deviceSummaryBlocks("The bridge is closed.\n- Three cracks\n- Work stops\nMore."),
    [
      { type: "paragraph", text: "The bridge is closed." },
      { type: "points", items: ["Three cracks", "Work stops"] },
      { type: "paragraph", text: "More." },
    ],
  )
})

test("a summary still being written, or empty, is never a broken list", () => {
  assert.deepEqual(deviceSummaryBlocks("One.\n- "), [{ type: "paragraph", text: "One." }])
  assert.deepEqual(deviceSummaryBlocks(""), [])
  assert.deepEqual(deviceSummaryBlocks(null), [])
})

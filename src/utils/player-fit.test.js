import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions -- Node ESM tests require the explicit source extension.
import { getBigPlayMiddle } from "./player-fit.js"

const SIZE = 48

test("the large Play is at the middle of the picture when the controls leave it free", () => {
  assert.equal(getBigPlayMiddle({ height: 324, free: 240, size: SIZE }), 162)
  // Just clear of the controls, with its gap.
  assert.equal(getBigPlayMiddle({ height: 200, free: 128, size: SIZE }), 100)
})

test("it goes to the middle of what the controls leave when they reach the picture's middle", () => {
  assert.equal(getBigPlayMiddle({ height: 200, free: 127, size: SIZE }), 63.5)
  assert.equal(getBigPlayMiddle({ height: 160, free: 56, size: SIZE }), 28)
})

test("it is left out when the controls leave less than its own size", () => {
  assert.equal(getBigPlayMiddle({ height: 160, free: 55, size: SIZE }), null)
  assert.equal(getBigPlayMiddle({ height: 0, free: 0, size: SIZE }), null)
})

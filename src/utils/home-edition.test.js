/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import assert from "node:assert/strict"
import test from "node:test"

import { HOME_EDITION_MIN_AGE_MS, isNewHomeEditionDue } from "./home-edition.js"

const NOW = 1_800_000_000_000
const back = {
  asked: false,
  atTop: true,
  builtAt: NOW - HOME_EDITION_MIN_AGE_MS,
  isOffline: false,
  isReading: false,
  now: NOW,
}

test("coming back to the top of an old Home makes a new edition", () => {
  assert.equal(isNewHomeEditionDue(back), true)
  assert.equal(isNewHomeEditionDue({ ...back, builtAt: back.builtAt + 1 }), false)
})

test("coming back never moves the page under a reader", () => {
  assert.equal(isNewHomeEditionDue({ ...back, atTop: false }), false)
  assert.equal(isNewHomeEditionDue({ ...back, isReading: true }), false)
})

test("a reader who asks gets a new edition at any place and age", () => {
  assert.equal(
    isNewHomeEditionDue({ ...back, asked: true, atTop: false, builtAt: NOW, isReading: true }),
    true,
  )
})

test("the offline copy never makes an edition, and one from it is replaced when the server is back", () => {
  assert.equal(isNewHomeEditionDue({ ...back, isOffline: true }), false)
  assert.equal(isNewHomeEditionDue({ ...back, asked: true, isOffline: true }), false)
  assert.equal(isNewHomeEditionDue({ ...back, builtAt: null }), true)
})

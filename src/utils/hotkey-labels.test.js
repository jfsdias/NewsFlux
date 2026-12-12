import assert from "node:assert/strict"
import { test } from "node:test"

import { formatHotkey } from "./hotkey-labels.js" // eslint-disable-line import/extensions

test("formatHotkey maps whole arrow names to arrows and capitalises the rest", () => {
  assert.equal(formatHotkey("left"), "←")
  assert.equal(formatHotkey("right"), "→")
  assert.equal(formatHotkey("up"), "↑")
  assert.equal(formatHotkey("down"), "↓")
  assert.equal(formatHotkey("n"), "N")
  assert.equal(formatHotkey("esc"), "Esc")
  assert.equal(formatHotkey("/"), "/")
})

test("formatHotkey formats combinations and keeps the plus key itself", () => {
  assert.equal(formatHotkey("shift+n"), "Shift + N")
  assert.equal(formatHotkey("ctrl+right"), "Ctrl + →")
  assert.equal(formatHotkey("shift+?"), "Shift + ?")
  assert.equal(formatHotkey("+"), "+")
})

test("formatHotkey does not mangle key names that contain an arrow word", () => {
  assert.equal(formatHotkey("pageup"), "Pageup")
  assert.equal(formatHotkey("pagedown"), "Pagedown")
  assert.equal(formatHotkey("ctrl+pageup"), "Ctrl + Pageup")
  assert.equal(formatHotkey("backup"), "Backup")
  assert.equal(formatHotkey("leftbracket"), "Leftbracket")
})

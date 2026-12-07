/* eslint import/extensions: off -- Native node:test ESM requires explicit extensions. */
import assert from "node:assert/strict"
import { test } from "node:test"

import {
  advanceTranslationRun,
  isLiveTask,
  isRunVersionStale,
  settleTaskState,
} from "./ai-task-state.js"

const IDLE = { key: null, view: "original", status: "idle" }
const loading = (controller, progress = null) => ({
  key: "article-a",
  view: "translated",
  status: "loading",
  controller,
  progress,
})

test("a loading task stays loading only while its own request can still finish", () => {
  const controller = new AbortController()
  const state = loading(controller)
  assert.equal(isLiveTask(state), true)
  assert.equal(settleTaskState(state, IDLE), state)
  controller.abort()
  assert.equal(isLiveTask(state), false)
  assert.equal(isLiveTask(loading(null)), false)
})

test("leaving an article mid-translation and coming back shows what landed, with Try again", () => {
  const controller = new AbortController()
  const progress = { chunkCount: 3, chunks: [[{ id: "b1" }], null, null] }
  const state = loading(controller, progress)
  controller.abort()
  const settled = settleTaskState(state, IDLE)
  assert.equal(settled.status, "partial")
  assert.equal(settled.errorCode, null)
  assert.equal(settled.controller, null)
  assert.equal(settled.progress, progress)
  assert.equal(settled.view, "translated")
})

test("a cancelled task with nothing landed goes back to idle; a loading state without a request too", () => {
  const controller = new AbortController()
  controller.abort()
  assert.equal(settleTaskState(loading(controller), IDLE), IDLE)
  assert.equal(settleTaskState(loading(null), IDLE), IDLE)
  assert.equal(settleTaskState(loading(null, { chunkCount: 2, chunks: [null, null] }), IDLE), IDLE)
  const briefingIdle = { key: "snapshot", visible: false, status: "idle" }
  assert.equal(
    settleTaskState({ key: "snapshot", visible: true, status: "loading" }, briefingIdle),
    briefingIdle,
  )
})

test("finished states are never touched", () => {
  for (const status of ["idle", "done", "partial", "paused", "error", "insufficient"]) {
    const state = { status, controller: null }
    assert.equal(settleTaskState(state, IDLE), state)
  }
})

test("a translation run re-keyed by saving fetched content keeps showing the translation", () => {
  // Tap Translate: the run shows "loading" under the key of the body on screen.
  const controller = new AbortController()
  let state = advanceTranslationRun(
    IDLE,
    "body-a",
    { view: "translated", status: "loading", controller },
    IDLE,
  )
  // Miniflux stored the body sanitized, so the run continues under the saved body's key.
  state = advanceTranslationRun(state, "body-b", { progress: null }, IDLE)
  assert.equal(state.key, "body-b")
  assert.equal(state.view, "translated")
  state = advanceTranslationRun(state, "body-b", { status: "done", controller: null }, IDLE)
  assert.equal(state.view, "translated", "never silently back to the original")
  assert.equal(state.status, "done")
})

test("a run on the same key keeps what it already set", () => {
  const state = { ...IDLE, key: "body-a", view: "translated", status: "loading", errorCode: null }
  assert.deepEqual(advanceTranslationRun(state, "body-a", { status: "paused" }, IDLE), {
    ...state,
    status: "paused",
  })
})

const shown = (displayedVersion, shortVersion = null) => ({ displayedVersion, shortVersion })

test("a run is stale when other content is shown under it, but not while it saves its own", () => {
  assert.equal(isRunVersionStale("v1", shown("v1")), false)
  assert.equal(isRunVersionStale("v1", shown("v2")), true, "content fetched under the run")
  assert.equal(isRunVersionStale(null, shown("v2")), false, "the run is saving the body on screen")
  assert.equal(
    isRunVersionStale("v1", shown("v2", "v1")),
    false,
    "the run reads the short version Miniflux still holds",
  )
  assert.equal(isRunVersionStale("v1", shown("v2", "v3")), true)
})

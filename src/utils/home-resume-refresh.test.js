/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import assert from "node:assert/strict"
import test from "node:test"

import { shouldRefreshHomeOnResume } from "./home-resume-refresh.js"

const NOW = 10_000_000
// A minute without reloading on return; one refresh per 1.2 s burst (home-resume-refresh.js).
const HOME_RESUME_MIN_AGE_MS = 60_000
const HOME_RESUME_DUPLICATE_WINDOW_MS = 1200

test("a Home loaded moments ago is not reloaded on focus or visibility", () => {
  for (const age of [0, 1000, HOME_RESUME_MIN_AGE_MS - 1]) {
    assert.equal(
      shouldRefreshHomeOnResume({
        now: NOW,
        lastRefreshAt: Number.NEGATIVE_INFINITY,
        loadedAt: NOW - age,
      }),
      false,
      `age ${age}`,
    )
  }
})

test("a Home older than a minute is reloaded when the reader comes back", () => {
  assert.equal(
    shouldRefreshHomeOnResume({
      now: NOW,
      lastRefreshAt: Number.NEGATIVE_INFINITY,
      loadedAt: NOW - HOME_RESUME_MIN_AGE_MS,
    }),
    true,
  )
})

test("a reconnection reloads at any age, but never twice in one burst", () => {
  assert.equal(
    shouldRefreshHomeOnResume({
      now: NOW,
      lastRefreshAt: Number.NEGATIVE_INFINITY,
      loadedAt: NOW,
      online: true,
    }),
    true,
  )
  assert.equal(
    shouldRefreshHomeOnResume({
      now: NOW,
      lastRefreshAt: NOW - HOME_RESUME_DUPLICATE_WINDOW_MS + 1,
      loadedAt: 0,
      online: true,
    }),
    false,
  )
})

/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  HOME_STORY_MAX_SIZE,
  HOME_STORY_WINDOW_HOURS,
  HOME_STORY_WINDOW_MS,
} from "./home-story-window.js"
import {
  STORY_RESEARCH_MAX_CLUSTER_SIZE,
  STORY_RESEARCH_MAX_TEMPORAL_SPAN_HOURS,
} from "./story-identity/constants.js"

test("every Home story stage uses the same window and story size", () => {
  assert.equal(HOME_STORY_WINDOW_HOURS, 24)
  assert.equal(HOME_STORY_WINDOW_MS, 86_400_000)
  assert.equal(STORY_RESEARCH_MAX_TEMPORAL_SPAN_HOURS, HOME_STORY_WINDOW_HOURS)
  assert.equal(STORY_RESEARCH_MAX_CLUSTER_SIZE, HOME_STORY_MAX_SIZE)
})

test("the story candidate ranker sidecar pairs entries within the same window", () => {
  const core = readFileSync(new URL("../../services/story_ranker/core.py", import.meta.url), "utf8")
  assert.equal(Number(core.match(/^PAIR_WINDOW_HOURS = (\d+)$/mu)?.[1]), HOME_STORY_WINDOW_HOURS)
})

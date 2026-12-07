// One time window for every Home story stage: Essentials recency, conservative story grouping, the
// Story Identity engine and the story candidate ranker sidecar (services/story_ranker/core.py
// PAIR_WINDOW_HOURS, checked by home-story-window.test.js). Two articles further apart than this are
// never treated as one story.
export const HOME_STORY_WINDOW_HOURS = 24
export const HOME_STORY_WINDOW_MS = HOME_STORY_WINDOW_HOURS * 3_600_000
// The most entries one Home story can hold, in the grouping and the Story Identity engine alike.
export const HOME_STORY_MAX_SIZE = 10

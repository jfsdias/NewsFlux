/**
 * Dedicated Web Worker for Feed Triage (L1+L3, and L2 pairs when the sidecar answered).
 *
 * Strict isolation, like the other domain worker:
 * - NO network calls.
 * - NO browser storage access.
 * - NO Miniflux state manipulation.
 * - Article bodies are received only to compute SimHash and the title×lead feature locally;
 *   nothing leaves the device from here.
 */

import { triageView } from "@/utils/feed-triage/triage"

if (globalThis.self !== undefined) {
  globalThis.addEventListener("message", function handleWorkerMessage(event) {
    const { data } = event
    if (!data || data.type !== "RUN_FEED_TRIAGE") {
      return
    }

    const {
      requestId,
      entries = [],
      nearDupPairs = [],
      nearDupMinCosine = null,
      markCounts = {},
      ownerMarks = {},
      nowMs,
    } = data

    try {
      const t0 = performance.now()
      const result = triageView(entries, {
        nearDupPairs,
        nearDupMinCosine,
        markCounts,
        ownerMarks,
        nowMs,
      })
      const t1 = performance.now()

      globalThis.postMessage({
        type: "FEED_TRIAGE_RESULT",
        requestId,
        largeView: result.largeView,
        groups: result.groups,
        clickbait: result.clickbait,
        timingMs: { totalMs: Math.round((t1 - t0) * 1000) / 1000 },
      })
    } catch (error) {
      globalThis.postMessage({
        type: "FEED_TRIAGE_ERROR",
        requestId,
        error: String(error?.message || error),
      })
    }
  })
}

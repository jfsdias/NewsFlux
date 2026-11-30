import { computed } from "nanostores"

import { visibleFeedsState } from "@/store/dataState"
import { getSourceHealth } from "@/utils/source-health"

// Health of every visible feed, keyed by feed id. Recomputed whenever the catalog changes (a
// refresh or a retry), which is when a check time can change.
const sourceHealthByFeedIdState = computed(
  visibleFeedsState,
  (feeds) => new Map(feeds.map((feed) => [feed.id, getSourceHealth(feed, Date.now())])),
)

export default sourceHealthByFeedIdState

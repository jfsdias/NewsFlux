// eslint-disable-next-line import/extensions
import { HOME_STORY_WINDOW_HOURS } from "./home-story-window.js"

// The most read entries Home asks for as Essentials candidates (one request per Home snapshot).
export const HOME_RECENT_READ_LIMIT = 100

// Page and count reconciliation share this fixed Home query and visibility policy.
// Named contract shared by the page adapter and pure request tests.
export const buildHomeEntryRequest = ({ pageSize, showHiddenFeeds, cursor, tieDrain }) => {
  const visibility = !showHiddenFeeds
  if (tieDrain) {
    return {
      status: "unread",
      order: "id",
      direction: "desc",
      limit: pageSize,
      globally_visible: visibility,
      published_after: tieDrain.bucketSecond - 1,
      published_before: tieDrain.bucketSecond + 1,
      ...(tieDrain.beforeEntryId !== null && {
        before_entry_id: tieDrain.beforeEntryId,
      }),
    }
  }

  return {
    status: "unread",
    order: "published_at",
    direction: "desc",
    limit: pageSize,
    globally_visible: visibility,
    ...(cursor !== undefined && cursor !== null && { published_before: cursor }),
  }
}

// Essentials may show a story the reader already read (ranked below an unread one of about the same
// weight), so Home also asks for the entries read in the Essentials window: newest first, the same
// visibility as the Home list, never more than HOME_RECENT_READ_LIMIT. `now` is in milliseconds.
export const buildHomeRecentReadRequest = ({ now, showHiddenFeeds }) => ({
  status: "read",
  order: "published_at",
  direction: "desc",
  limit: HOME_RECENT_READ_LIMIT,
  globally_visible: !showHiddenFeeds,
  published_after: Math.floor(now / 1000) - HOME_STORY_WINDOW_HOURS * 3600,
})

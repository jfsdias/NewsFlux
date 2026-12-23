/* eslint-disable import/extensions -- Native Node ESM tests import these modules directly. */
import { MAX_ENTRY_IDS_PER_PAGE } from "./constants.js"
import { HOME_STORY_WINDOW_HOURS } from "./home-story-window.js"
/* eslint-enable import/extensions */

// The most read entries Home asks for as Essentials candidates (one request per Home snapshot).
const HOME_RECENT_READ_LIMIT = 100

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

// The panorama band's headline pages (NF-0906): every entry of the last 24 h, read or not, ordered
// by id newest first, with no status and no date filter beyond `publishedAfter` (seconds). The id
// filters are omitted when null: the first page starts at the newest entry, later pages at
// `afterEntryId` (only what is new) and stop before `beforeEntryId` (the previous page's smallest id).
export const buildPanoramaEntriesRequest = ({
  publishedAfter,
  afterEntryId = null,
  beforeEntryId = null,
  limit,
  showHiddenFeeds,
}) => ({
  order: "id",
  direction: "desc",
  limit,
  globally_visible: !showHiddenFeeds,
  ...(publishedAfter !== null &&
    publishedAfter !== undefined && { published_after: publishedAfter }),
  ...(afterEntryId !== null && afterEntryId !== undefined && { after_entry_id: afterEntryId }),
  ...(beforeEntryId !== null && beforeEntryId !== undefined && { before_entry_id: beforeEntryId }),
})

// The unread ids of the same window, one page (limit 10,000) is enough.
export const buildPanoramaUnreadIdsRequest = ({
  publishedAfter,
  limit = MAX_ENTRY_IDS_PER_PAGE,
}) => ({
  status: "unread",
  published_after: publishedAfter,
  limit,
})

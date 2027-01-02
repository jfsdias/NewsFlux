// "Always get full text from this source": the feed's `crawler` flag, kept in the catalog. Pure
// helpers only; the request and the messages live in `hooks/useSourceFullText.js`.

// Sets `crawler` on the one feed with this id and keeps every other feed object as it is, so the
// list that Settings shows follows the change without a reload.
export const applyFullTextToFeeds = (feeds, feedId, crawler) =>
  feeds.map((feed) => (Number(feed.id) === Number(feedId) ? { ...feed, crawler } : feed))

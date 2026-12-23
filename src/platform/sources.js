/** The sources the phone offers in its widgets, shortcuts and car. Pure. */
const MAX_SOURCES = 2000
const MAX_TITLE = 500

const clean = (text) => (text ?? "").trim().slice(0, MAX_TITLE)

const buildSources = (feeds, hiddenIds = new Set()) =>
  feeds
    .filter((feed) => !hiddenIds.has(feed.id) && clean(feed.title) !== "")
    .slice(0, MAX_SOURCES)
    .map((feed) => ({
      id: feed.id,
      title: clean(feed.title),
      category: clean(feed.category?.title),
    }))

export default buildSources

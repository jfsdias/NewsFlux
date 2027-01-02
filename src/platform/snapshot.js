/** The stories the phone app shares with its widgets, search and notifications. Pure. */
const MAX_ESSENTIALS = 8
const MAX_LATEST = 40
const MAX_EXCERPT = 600
const MAX_TITLE = 500

const clean = (text) => (typeof text === "string" ? text.replaceAll(/\s+/gu, " ").trim() : "")

const cut = (text, limit) => {
  if (text.length <= limit) {
    return text
  }
  const part = text.slice(0, limit - 1)
  return `${part.slice(0, Math.max(part.lastIndexOf(" "), limit - 60))}…`
}

const httpsUrl = (value) => {
  try {
    const url = new URL(value)
    return url.protocol === "https:" && !url.username && !url.password ? url.href : ""
  } catch {
    return ""
  }
}

const webUrl = (value) => (/^https?:\/\//iu.test(value ?? "") ? value : "")

/**
 * @param {Object} entry
 * @param {{ toText?: (html: string) => string }} [options] turns feed HTML into plain text
 */
const toStory = (entry, { toText = () => "" } = {}) => ({
  id: Number(entry.id),
  title: clean(entry.title).slice(0, MAX_TITLE),
  source: clean(entry.feed?.title),
  feedId: Number(entry.feed_id ?? entry.feed?.id ?? 0),
  publishedAt: entry.published_at ?? "",
  url: webUrl(entry.url),
  excerpt: cut(clean(toText(entry.content ?? "")), MAX_EXCERPT),
  image: httpsUrl(entry.coverSource ?? ""),
  starred: Boolean(entry.starred),
  read: entry.status === "read",
})

const isStory = (story) => Number.isSafeInteger(story.id) && story.id > 0 && story.title !== ""

export const buildSnapshot = ({ essentials, entries, unread, now = Date.now(), toText }) => {
  const newestFirst = entries
    .filter((entry) => entry.status === "unread")
    .toSorted((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
  const stories = (list, limit) => {
    const picked = []
    for (const entry of list) {
      if (picked.length === limit) {
        break
      }
      const story = toStory(entry, { toText })
      if (isStory(story)) {
        picked.push(story)
      }
    }
    return picked
  }
  return {
    v: 1,
    updatedAt: new Date(now).toISOString(),
    unread: Math.max(0, Math.trunc(Number(unread)) || 0),
    essentials: stories(essentials, MAX_ESSENTIALS),
    latest: stories(newestFirst, MAX_LATEST),
  }
}

/** The same snapshot after stories changed in the reader; null when nothing in it changed. */
export const patchSnapshot = (snapshot, { changes, unread, now = Date.now() }) => {
  let changed = unread !== snapshot.unread
  const patch = (story) => {
    const change = changes.get(story.id)
    const next = change ? { ...story, ...change } : story
    if (next.read !== story.read || next.starred !== story.starred) {
      changed = true
      return next
    }
    return story
  }
  const essentials = snapshot.essentials.map((story) => patch(story))
  const latest = snapshot.latest.map((story) => patch(story)).filter((story) => !story.read)
  return changed
    ? { ...snapshot, unread, essentials, latest, updatedAt: new Date(now).toISOString() }
    : null
}

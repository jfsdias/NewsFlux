/**
 * Catch up as a magazine (docs/design/morning-edition.md): the session's unread stories, oldest
 * first, grouped into sections (one per folder) and cut into pages that never mix sections. Pure
 * functions: the view measures the page and applies turns to Miniflux.
 */

// One session is one request: enough for a long gap between visits, bounded for the device.
export const MORNING_QUEUE_LIMIT = 250

/**
 * The session's stories in a stable order: what was loaded first stays where it is (read or not),
 * and a refresh only appends stories that arrived since. Duplicates collapse.
 */
export const mergeSessionIds = (sessionIds, loadedIds) => {
  const known = new Set(sessionIds)
  const added = []
  for (const id of loadedIds) {
    if (!known.has(id)) {
      known.add(id)
      added.push(id)
    }
  }
  return added.length === 0 ? sessionIds : [...sessionIds, ...added]
}

/**
 * Groups stories into sections in the folder order the app uses (folders it does not know follow,
 * in the order they first appear), keeping queue order inside a section.
 *
 * @param {{ id: number, sectionId: string }[]} stories queue order
 * @param {string[]} sectionOrder folder ids, in the app's order
 * @returns {{ id: string, stories: object[] }[]}
 */
export const buildSections = (stories, sectionOrder = []) => {
  const byId = new Map()
  for (const story of stories) {
    const key = String(story.sectionId)
    if (!byId.has(key)) {
      byId.set(key, [])
    }
    byId.get(key).push(story)
  }
  const rank = new Map(sectionOrder.map((id, index) => [String(id), index]))
  const appearance = [...byId.keys()]
  return appearance
    .toSorted((first, second) => {
      const firstRank = rank.get(first) ?? sectionOrder.length + appearance.indexOf(first)
      const secondRank = rank.get(second) ?? sectionOrder.length + appearance.indexOf(second)
      return firstRank - secondRank
    })
    .map((id) => ({ id, stories: byId.get(id) }))
}

/**
 * The lead: the first story on the page with an image, else the first story. What is not news leads
 * only a page that has nothing else.
 */
const pickLead = (stories) => {
  const news = stories.filter(({ isNews }) => isNews !== false)
  const candidates = news.length > 0 ? news : stories
  return (candidates.find((story) => story.hasImage) ?? candidates[0]).id
}

// The stories of the page that starts at `from`: the most that fit, up to `slots`, and one at least
// (a story taller than the page has a page of its own, which scrolls).
const cutPage = (stories, from, slots, fits) => {
  for (let count = Math.min(slots, stories.length - from); count > 1; count -= 1) {
    const page = stories.slice(from, from + count)
    const ids = page.map(({ id }) => id)
    if (fits(ids, pickLead(page))) {
      return page
    }
  }
  return stories.slice(from, from + 1)
}

const cutSection = (stories, slots, fits) => {
  const cuts = []
  let from = 0
  while (from < stories.length) {
    const page = cutPage(stories, from, slots, fits)
    cuts.push(page)
    from += page.length
  }
  return cuts
}

/**
 * Cuts each section into pages of up to `slotsPerPage` stories (one lead and the rest secondaries):
 * a page holds only the stories that `fits` says are whole on it.
 *
 * @param {{ id: number, sectionId: string, hasImage: boolean, isNews?: boolean }[]} stories queue order
 * @param {{ sectionOrder?: string[], slotsPerPage: number,
 *   fits?: (ids: number[], leadId: number) => boolean }} options
 * @returns {{ index: number, sectionId: string, sectionPage: number, sectionPages: number,
 *   ids: number[], leadId: number, secondaryIds: number[] }[]}
 */
export const buildMagazinePages = (
  stories,
  { fits = () => true, sectionOrder = [], slotsPerPage },
) => {
  const slots = Math.max(1, Math.floor(slotsPerPage))
  const pages = []
  for (const section of buildSections(stories, sectionOrder)) {
    const cuts = cutSection(section.stories, slots, fits)
    for (const [page, pageStories] of cuts.entries()) {
      const leadId = pickLead(pageStories)
      pages.push({
        index: pages.length,
        sectionId: section.id,
        sectionPage: page + 1,
        sectionPages: cuts.length,
        ids: pageStories.map(({ id }) => id),
        leadId,
        secondaryIds: pageStories.map(({ id }) => id).filter((id) => id !== leadId),
      })
    }
  }
  return pages
}

/** Whether the page shows the story, as its lead or as a secondary one. */
export const isStoryOnPage = (page, storyId) => Boolean(page?.ids.includes(storyId))

/** The page holding a story, or -1. Used to keep the reader's place when pages are re-cut. */
export const findPageOf = (pages, storyId) => pages.findIndex((page) => page.ids.includes(storyId))

/** A section's first page (its chip in the table of contents), or -1. */
export const findSectionStart = (pages, sectionId) =>
  pages.findIndex((page) => page.sectionId === String(sectionId))

/**
 * What a forward turn marks read: every story on the page(s) being left (two on a spread) that is
 * still unread and not starred. Starred stories are saved for later and stay unread.
 *
 * @param {Object[]} pages
 * @param {{ fromIndex: number, pagesPerView?: number, entryOf: (id: number) => Object | null }} options
 * @returns {number[]}
 */
export const selectTurnMarkIds = (pages, { entryOf, fromIndex, pagesPerView = 1 }) =>
  pages
    .slice(Math.max(0, fromIndex), Math.max(0, fromIndex) + pagesPerView)
    .flatMap((page) => page.ids)
    .filter((id) => {
      const entry = entryOf(id)
      // Boolean(entry) guards the reads below; the cast records that guarantee.
      return (
        Boolean(entry) &&
        /** @type {Object} */ (entry).status === "unread" &&
        !(/** @type {Object} */ (entry).starred)
      )
    })

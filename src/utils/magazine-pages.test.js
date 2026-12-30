import assert from "node:assert/strict"
import test from "node:test"

const {
  buildMagazinePages,
  buildSections,
  findPageOf,
  findSectionStart,
  isStoryOnPage,
  mergeSessionIds,
  selectTurnMarkIds,
} = await import(new URL("magazine-pages.js", import.meta.url))

// Queue order (oldest first) mixing three folders; "img" marks stories with an image.
const story = (id, sectionId, hasImage = false) => ({ id, sectionId, hasImage })
const QUEUE = [
  story(1, "11"),
  story(2, "12", true),
  story(3, "11", true),
  story(4, "13"),
  story(5, "11"),
  story(6, "12"),
  story(7, "11", true),
  story(8, "13", true),
  story(9, "11"),
  story(10, "12"),
]

test("MAG-PAGES-1: sections follow the app's folder order and keep queue order inside", () => {
  const sections = buildSections(QUEUE, ["13", "11", "12"])
  assert.deepEqual(
    sections.map(({ id, stories }) => [id, stories.map(({ id: storyId }) => storyId)]),
    [
      ["13", [4, 8]],
      ["11", [1, 3, 5, 7, 9]],
      ["12", [2, 6, 10]],
    ],
  )
  // A folder the app does not list follows, in the order it first appears.
  const unknown = buildSections([story(1, "99"), story(2, "11"), story(3, "98")], ["11"])
  assert.deepEqual(
    unknown.map(({ id }) => id),
    ["11", "99", "98"],
  )
})

test("MAG-PAGES-2: a page never mixes sections; each section is cut into pages of the slot count", () => {
  const pages = buildMagazinePages(QUEUE, { sectionOrder: ["11", "12", "13"], slotsPerPage: 3 })
  assert.deepEqual(
    pages.map(({ ids, sectionId }) => [sectionId, ids]),
    [
      ["11", [1, 3, 5]],
      ["11", [7, 9]],
      ["12", [2, 6, 10]],
      ["13", [4, 8]],
    ],
  )
  for (const page of pages) {
    const sections = new Set(page.ids.map((id) => QUEUE.find((entry) => entry.id === id).sectionId))
    assert.equal(sections.size, 1, `page ${page.index} mixes sections`)
    assert.ok(page.ids.length <= 3)
  }
  assert.deepEqual(
    pages.map(({ index, sectionPage, sectionPages }) => [index, sectionPage, sectionPages]),
    [
      [0, 1, 2],
      [1, 2, 2],
      [2, 1, 1],
      [3, 1, 1],
    ],
  )
  // Every story is on exactly one page.
  assert.deepEqual(
    pages.flatMap(({ ids }) => ids).toSorted((a, b) => a - b),
    QUEUE.map(({ id }) => id),
  )
})

test("MAG-PAGES-3: the lead is the first story with an image, else the first story", () => {
  const pages = buildMagazinePages(QUEUE, { sectionOrder: ["11", "12", "13"], slotsPerPage: 3 })
  // [1, 3, 5]: 3 has the first image; the others stay in queue order.
  assert.equal(pages[0].leadId, 3)
  assert.deepEqual(pages[0].secondaryIds, [1, 5])
  // [7, 9]: 7 has an image and is first.
  assert.equal(pages[1].leadId, 7)
  assert.deepEqual(pages[1].secondaryIds, [9])
  // [2, 6, 10]: 2 has the image.
  assert.equal(pages[2].leadId, 2)
  // No image on the page: the first story leads (a text lead).
  const textOnly = buildMagazinePages([story(1, "11"), story(2, "11")], { slotsPerPage: 4 })
  assert.equal(textOnly[0].leadId, 1)
  assert.deepEqual(textOnly[0].secondaryIds, [2])
})

test("MAG-PAGES-4: the order is stable: read stories keep their place and a refresh only appends", () => {
  const first = mergeSessionIds([], [1, 2, 3, 4])
  assert.deepEqual(first, [1, 2, 3, 4])
  // A refresh after a turn: 1 and 2 are read (gone from the unread list), 5 arrived.
  const refreshed = mergeSessionIds(first, [3, 4, 5, 5])
  assert.deepEqual(refreshed, [1, 2, 3, 4, 5])
  // Nothing new: the same array comes back (no re-render, no re-cut).
  assert.equal(mergeSessionIds(refreshed, [5, 4]), refreshed)
  // Pages are cut from the whole session, so the read stories stay on their page.
  const stories = refreshed.map((id) => story(id, "11", id === 4))
  const before = buildMagazinePages(stories.slice(0, 4), { slotsPerPage: 2 })
  const after = buildMagazinePages(stories, { slotsPerPage: 2 })
  assert.deepEqual(
    after.slice(0, before.length).map(({ ids }) => ids),
    before.map(({ ids }) => ids),
  )
  assert.equal(findPageOf(after, 3), 1)
  assert.equal(findPageOf(after, 99), -1)
  assert.equal(findSectionStart(after, "11"), 0)
  assert.equal(findSectionStart(after, 12), -1)
})

test("MAG-PAGES-5: a forward turn marks the page left: unread and not starred only", () => {
  const pages = buildMagazinePages(QUEUE, { sectionOrder: ["11", "12", "13"], slotsPerPage: 3 })
  const entries = new Map(QUEUE.map(({ id }) => [id, { id, status: "unread", starred: false }]))
  entries.set(1, { id: 1, status: "unread", starred: true })
  entries.set(5, { id: 5, status: "read", starred: false })
  const entryOf = (id) => entries.get(id) ?? null
  // Page 0 holds 1 (starred), 3, 5 (already read): only 3 is marked.
  assert.deepEqual(selectTurnMarkIds(pages, { entryOf, fromIndex: 0 }), [3])
  // A spread turns two pages at once: pages 0 and 1.
  assert.deepEqual(selectTurnMarkIds(pages, { entryOf, fromIndex: 0, pagesPerView: 2 }), [3, 7, 9])
  // The last page of a spread on its own; past the end there is nothing to mark.
  assert.deepEqual(selectTurnMarkIds(pages, { entryOf, fromIndex: 3, pagesPerView: 2 }), [4, 8])
  assert.deepEqual(selectTurnMarkIds(pages, { entryOf, fromIndex: 4 }), [])
  // A story the view no longer knows is not marked.
  assert.deepEqual(selectTurnMarkIds(pages, { entryOf: () => null, fromIndex: 0 }), [])
})

test("isStoryOnPage finds the lead and the secondary stories, and no story past the last page", () => {
  const pages = buildMagazinePages(QUEUE, { slotsPerPage: 3 })
  const page = pages.find(({ secondaryIds }) => secondaryIds.length > 0)
  assert.ok(page)
  assert.equal(isStoryOnPage(page, page.leadId), true)
  assert.equal(isStoryOnPage(page, page.secondaryIds[0]), true)
  assert.equal(isStoryOnPage(page, -1), false)
  assert.equal(isStoryOnPage(undefined, page.leadId), false)
})

const kindStory = (id, hasImage, isNews) => ({ id, sectionId: "11", hasImage, isNews })
const leadOf = (...stories) => buildMagazinePages(stories, { slotsPerPage: 3 })[0].leadId

test("what is not news leads a page only when the page has nothing else", () => {
  assert.equal(
    leadOf(kindStory(1, true, false), kindStory(2, false, true), kindStory(3, true, true)),
    3,
  )
  assert.equal(leadOf(kindStory(1, true, false), kindStory(2, false, true)), 2)
  assert.equal(leadOf(kindStory(1, false, false), kindStory(2, true, false)), 2)
})

test("MAG-PAGES-FIT-1: a page takes only the stories that fit; the rest goes to the next one", () => {
  // Each story's height; a page is 100 high.
  const heights = { 1: 40, 3: 40, 5: 40, 7: 120, 9: 30 }
  const fits = (ids) => ids.reduce((sum, id) => sum + (heights[id] ?? 10), 0) <= 100
  const pages = buildMagazinePages(
    QUEUE.filter((entry) => entry.sectionId === "11"),
    { fits, sectionOrder: ["11"], slotsPerPage: 3 },
  )
  // A story taller than the page on its own still gets one.
  assert.deepEqual(
    pages.map(({ ids }) => ids),
    [[1, 3], [5], [7], [9]],
  )
  assert.deepEqual(
    pages.map(({ sectionPage, sectionPages }) => [sectionPage, sectionPages]),
    [
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ],
  )
})

test("MAG-PAGES-FIT-2: the slot count stays the most a page holds, and the fit sees its lead", () => {
  const seen = []
  const fits = (ids, leadId) => {
    seen.push([ids.join(","), leadId])
    return true
  }
  const pages = buildMagazinePages(QUEUE, { fits, sectionOrder: ["11"], slotsPerPage: 3 })
  assert.ok(pages.every(({ ids }) => ids.length <= 3))
  // The lead of a longer page is the first story with an image, as the page will have it.
  assert.ok(seen.some(([ids, leadId]) => ids === "1,3" && leadId === 3))
})

import assert from "node:assert/strict"
import test from "node:test"

const { getEntryIdFromFocusTarget, resolveListKeyboardStep } = await import(
  new URL("list-keyboard-navigation.js", import.meta.url)
)

const ENTRIES = [
  { id: 101, status: "read" },
  { id: 102, status: "unread" },
  { id: 103, status: "read" },
  { id: 104, status: "unread" },
]

test("resolveListKeyboardStep handles empty lists cleanly", () => {
  assert.deepEqual(resolveListKeyboardStep({ items: [], direction: "next" }), {
    index: -1,
    item: null,
    moved: false,
    wrapped: false,
    boundary: "empty",
  })
  assert.deepEqual(resolveListKeyboardStep({ items: null, direction: "prev" }), {
    index: -1,
    item: null,
    moved: false,
    wrapped: false,
    boundary: "empty",
  })
})

test("resolveListKeyboardStep enters list at first or last matching item when nothing is focused", () => {
  const nextFromNone = resolveListKeyboardStep({ items: ENTRIES, direction: "next" })
  assert.equal(nextFromNone.index, 0)
  assert.equal(nextFromNone.item.id, 101)
  assert.equal(nextFromNone.moved, true)

  const prevFromNone = resolveListKeyboardStep({ items: ENTRIES, direction: "prev" })
  assert.equal(prevFromNone.index, 3)
  assert.equal(prevFromNone.item.id, 104)
  assert.equal(prevFromNone.moved, true)

  const firstUnread = resolveListKeyboardStep({
    items: ENTRIES,
    direction: "next",
    predicate: (entry) => entry.status === "unread",
  })
  assert.equal(firstUnread.index, 1)
  assert.equal(firstUnread.item.id, 102)
})

test("resolveListKeyboardStep stops at start and end boundaries unless wrap is enabled", () => {
  const atStart = resolveListKeyboardStep({
    items: ENTRIES,
    currentIndex: 0,
    direction: "prev",
  })
  assert.deepEqual(atStart, {
    index: 0,
    item: ENTRIES[0],
    moved: false,
    wrapped: false,
    boundary: "start",
  })

  const atEnd = resolveListKeyboardStep({
    items: ENTRIES,
    currentId: 104,
    direction: "next",
  })
  assert.deepEqual(atEnd, {
    index: 3,
    item: ENTRIES[3],
    moved: false,
    wrapped: false,
    boundary: "end",
  })

  const wrappedEnd = resolveListKeyboardStep({
    items: ENTRIES,
    currentId: 104,
    direction: "next",
    wrap: true,
  })
  assert.equal(wrappedEnd.index, 0)
  assert.equal(wrappedEnd.moved, true)
  assert.equal(wrappedEnd.wrapped, true)

  const wrappedStart = resolveListKeyboardStep({
    items: ENTRIES,
    currentIndex: 0,
    direction: "prev",
    wrap: true,
  })
  assert.equal(wrappedStart.index, 3)
  assert.equal(wrappedStart.moved, true)
  assert.equal(wrappedStart.wrapped, true)
})

test("resolveListKeyboardStep respects LTR and RTL browsing directions", () => {
  const ltrRight = resolveListKeyboardStep({
    items: ENTRIES,
    currentIndex: 1,
    direction: "right",
    browsingDirection: "ltr",
  })
  assert.equal(ltrRight.index, 2)

  const ltrLeft = resolveListKeyboardStep({
    items: ENTRIES,
    currentIndex: 1,
    direction: "left",
    browsingDirection: "ltr",
  })
  assert.equal(ltrLeft.index, 0)

  const rtlRight = resolveListKeyboardStep({
    items: ENTRIES,
    currentIndex: 1,
    direction: "right",
    browsingDirection: "rtl",
  })
  assert.equal(rtlRight.index, 0)

  const rtlLeft = resolveListKeyboardStep({
    items: ENTRIES,
    currentIndex: 1,
    direction: "left",
    browsingDirection: "rtl",
  })
  assert.equal(rtlLeft.index, 2)
})

test("resolveListKeyboardStep skips non-matching items", () => {
  const nextUnread = resolveListKeyboardStep({
    items: ENTRIES,
    currentId: "102",
    direction: "next",
    predicate: (entry) => entry.status === "unread",
  })
  assert.equal(nextUnread.index, 3)
  assert.equal(nextUnread.item.id, 104)
  assert.equal(nextUnread.moved, true)

  const prevUnread = resolveListKeyboardStep({
    items: ENTRIES,
    currentId: 104,
    direction: "prev",
    predicate: (entry) => entry.status === "unread",
  })
  assert.equal(prevUnread.index, 1)
  assert.equal(prevUnread.item.id, 102)

  const noMatchingUnread = resolveListKeyboardStep({
    items: [
      { id: 1, status: "read" },
      { id: 2, status: "read" },
    ],
    direction: "next",
    predicate: (entry) => entry.status === "unread",
  })
  assert.deepEqual(noMatchingUnread, {
    index: -1,
    item: null,
    moved: false,
    wrapped: false,
    boundary: "no-match",
  })
})

test("getEntryIdFromFocusTarget resolves entry id directly or from listitem wrapper", () => {
  assert.equal(getEntryIdFromFocusTarget(null), null)
  assert.equal(
    getEntryIdFromFocusTarget({
      closest: (selector) =>
        selector === "[data-entry-id]" ? { dataset: { entryId: "42" } } : null,
    }),
    "42",
  )
  assert.equal(
    getEntryIdFromFocusTarget({
      closest: (selector) =>
        selector === "[role='listitem']"
          ? { querySelector: () => ({ dataset: { entryId: "99" } }) }
          : null,
    }),
    "99",
  )
})

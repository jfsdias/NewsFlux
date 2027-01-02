import assert from "node:assert/strict"
import test, { after, afterEach } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, render } = dom
const { default: useLoadMore } = await dom.load("/src/hooks/useLoadMore.js")
const { contentState } = await dom.load("/src/store/contentState.js")
const { dataState } = await dom.load("/src/store/dataState.js")

const initialContent = contentState.get()
const initialData = dataState.get()
after(dom.close)
afterEach(async () => {
  await dom.cleanup()
  contentState.set(initialContent)
  dataState.set(initialData)
})

const story = (id) => ({
  id,
  title: `Story ${id}`,
  content: "",
  published_at: "2026-12-31T00:00:00Z",
})
const page = (id) => ({ entries: [story(id)], total: 2 })
const showList = (infoId, firstId) => {
  const snapshot = contentState.get()
  contentState.set({
    ...snapshot,
    infoFrom: "feed",
    infoId,
    articleListSnapshotRevision: snapshot.articleListSnapshotRevision + 1,
    entries: [story(firstId)],
    total: 2,
  })
}

const PaginationButton = ({ getEntries }) => {
  const { handleLoadMore, loadingMore } = useLoadMore()
  return createElement("button", {
    "aria-busy": loadingMore,
    onClick: () => void handleLoadMore(getEntries),
  })
}

test("a new list can paginate while an old answer is pending", async () => {
  const oldPage = Promise.withResolvers()
  const nextPage = Promise.withResolvers()
  let nextCalls = 0
  const getNextPage = () => {
    nextCalls += 1
    return nextPage.promise
  }
  showList(1, 10)
  const view = await render(createElement(PaginationButton, { getEntries: () => oldPage.promise }))
  const button = view.container.querySelector("button")

  await act(async () => button.click())
  assert.equal(button.getAttribute("aria-busy"), "true")

  await act(async () => showList(2, 20))
  await view.rerender(createElement(PaginationButton, { getEntries: getNextPage }))
  assert.equal(button.getAttribute("aria-busy"), "false")
  await act(async () => {
    button.click()
    button.click()
  })
  assert.equal(nextCalls, 1)
  assert.equal(button.getAttribute("aria-busy"), "true")

  await act(async () => oldPage.resolve(page(11)))
  assert.deepEqual(
    contentState.get().entries.map(({ id }) => id),
    [20],
  )
  assert.equal(button.getAttribute("aria-busy"), "true")

  await act(async () => nextPage.resolve(page(21)))
  assert.deepEqual(
    contentState.get().entries.map(({ id }) => id),
    [20, 21],
  )
  assert.equal(button.getAttribute("aria-busy"), "false")
})

for (const revision of ["snapshot", "session"]) {
  test(`a new ${revision} can paginate on the same list`, async () => {
    const oldPage = Promise.withResolvers()
    const nextPage = Promise.withResolvers()
    showList(1, 10)
    const view = await render(
      createElement(PaginationButton, { getEntries: () => oldPage.promise }),
    )
    const button = view.container.querySelector("button")
    await act(async () => button.click())

    await act(async () => {
      if (revision === "snapshot") {
        showList(1, 10)
      } else {
        dataState.setKey("sessionRevision", dataState.get().sessionRevision + 1)
      }
    })
    await view.rerender(createElement(PaginationButton, { getEntries: () => nextPage.promise }))
    assert.equal(button.getAttribute("aria-busy"), "false")
    await act(async () => button.click())

    await act(async () => nextPage.resolve(page(12)))
    await act(async () => oldPage.resolve(page(11)))
    assert.deepEqual(
      contentState.get().entries.map(({ id }) => id),
      [10, 12],
    )
    assert.equal(button.getAttribute("aria-busy"), "false")
  })
}

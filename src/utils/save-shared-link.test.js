import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions -- Node ESM tests require explicit extension.
import createSaveSharedLink from "./save-shared-link.js"
// eslint-disable-next-line import/extensions -- Node ESM tests require explicit extension.
import { SAVED_LINKS_FEED_URL } from "./saved-links.js"

const holder = { id: 9, feed_url: SAVED_LINKS_FEED_URL, disabled: true }

const makeDeps = ({
  feeds = [holder],
  serverFeeds = feeds,
  categories = [{ id: 1, title: "Tecnologia" }],
  calls,
}) => {
  const deps = {
    feeds: () => feeds,
    categories: () => categories,
    serverFeeds: async () => serverFeeds,
    createHolder: async (categoryId) => ({ feed_id: 9, categoryId }),
    importEntry: async (feedId, payload) => ({ alreadyThere: false, entryId: 55 }),
    fetchContent: async () => ({ content: "<p>text</p>" }),
    getEntry: async () => ({ id: 55, starred: false }),
    starEntry: async () => {},
  }
  for (const [name, implementation] of Object.entries(deps)) {
    if (name !== "feeds" && name !== "categories") {
      deps[name] = (...args) => {
        calls.push({ name, args })
        return implementation(...args)
      }
    }
  }
  return deps
}

test("holder absent: the holder is created first, in the first folder, then the import, then the text", async () => {
  const calls = []
  const save = createSaveSharedLink(makeDeps({ feeds: [], calls }))
  const result = await save({ url: "https://example.org/a?x=1", title: "A page" })
  assert.deepEqual(result, { outcome: "saved", entryId: 55 })
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["serverFeeds", "createHolder", "importEntry", "fetchContent"],
  )
  assert.equal(calls[1].args[0], 1)
  assert.deepEqual(calls[2].args, [
    9,
    { url: "https://example.org/a?x=1", title: "A page", status: "unread", starred: true },
  ])
  assert.equal(calls[3].args[0], 55)
})

test("holder present: no creation, only the import and the text", async () => {
  const calls = []
  const save = createSaveSharedLink(makeDeps({ calls }))
  await save({ url: "https://example.org/a", title: "" })
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["importEntry", "fetchContent"],
  )
  // No share title: the story is called by host and path, without scheme and query.
  assert.equal(calls[0].args[1].title, "example.org/a")
})

test("two saves at the same moment create one holder and import into it", async () => {
  const calls = []
  const save = createSaveSharedLink(makeDeps({ feeds: [], calls }))
  const [first, second] = await Promise.all([
    save({ url: "https://example.org/a", title: "" }),
    save({ url: "https://example.org/b", title: "" }),
  ])
  assert.deepEqual(first, { outcome: "saved", entryId: 55 })
  assert.deepEqual(second, { outcome: "saved", entryId: 55 })
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["serverFeeds", "createHolder", "importEntry", "importEntry", "fetchContent", "fetchContent"],
  )
  assert.equal(calls.filter(({ name }) => name === "createHolder").length, 1)
  assert.ok(calls.filter(({ name }) => name === "importEntry").every(({ args }) => args[0] === 9))
})

test("a failed holder creation is not remembered: the next save tries again", async () => {
  const calls = []
  const deps = makeDeps({ feeds: [], calls })
  let failures = 1
  const baseCreate = deps.createHolder
  deps.createHolder = async (categoryId) => {
    const result = await baseCreate(categoryId)
    if (failures > 0) {
      failures -= 1
      throw Object.assign(new Error("refused"), { status: 403 })
    }
    return result
  }
  const save = createSaveSharedLink(deps)
  await assert.rejects(save({ url: "https://example.org/a", title: "" }), { status: 403 })
  const result = await save({ url: "https://example.org/a", title: "" })
  assert.equal(result.outcome, "saved")
  assert.equal(calls.filter(({ name }) => name === "createHolder").length, 2)
})

test("the app opened cold: the catalog is empty, the server has the holder, none is created", async () => {
  const calls = []
  const save = createSaveSharedLink(
    makeDeps({ feeds: [], serverFeeds: [holder], categories: [], calls }),
  )
  const result = await save({ url: "https://example.org/a", title: "" })
  assert.equal(result.outcome, "saved")
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["serverFeeds", "importEntry", "fetchContent"],
  )
})

test("the holder was deleted elsewhere: a new one is created and takes the page", async () => {
  const calls = []
  const gone = { ...holder, id: 4 }
  const deps = makeDeps({ feeds: [gone], serverFeeds: [], calls })
  const { importEntry } = deps
  deps.importEntry = async (feedId, payload) => {
    const answer = await importEntry(feedId, payload)
    if (feedId === gone.id) {
      throw Object.assign(new Error("Request failed"), { name: "SafeRequestError", status: 400 })
    }
    return answer
  }
  const save = createSaveSharedLink(deps)
  const result = await save({ url: "https://example.org/a", title: "" })
  assert.deepEqual(result, { outcome: "saved", entryId: 55 })
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["importEntry", "serverFeeds", "createHolder", "importEntry", "fetchContent"],
  )
  assert.equal(calls[3].args[0], 9)
})

test("already there, but its star cannot be read: the save rejects, it never says 'Already saved'", async () => {
  const deps = makeDeps({ calls: [] })
  deps.importEntry = async () => ({ alreadyThere: true, entryId: 55 })
  deps.getEntry = async () => {
    throw Object.assign(new Error("Request failed"), { category: "network" })
  }
  const save = createSaveSharedLink(deps)
  await assert.rejects(save({ url: "https://example.org/a", title: "" }), { category: "network" })
})

test("already there (200): it is starred only when it is not, and no text is fetched again", async () => {
  const calls = []
  const deps = makeDeps({ calls })
  deps.importEntry = async (feedId, payload) => {
    calls.push({ name: "importEntry", args: [feedId, payload] })
    return { alreadyThere: true, entryId: 55 }
  }
  const save = createSaveSharedLink(deps)
  const result = await save({ url: "https://example.org/a", title: "A page" })
  assert.deepEqual(result, { outcome: "already-saved", entryId: 55 })
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["importEntry", "getEntry", "starEntry"],
  )
})

test("already there and already starred: no star call", async () => {
  const calls = []
  const deps = makeDeps({ calls })
  deps.importEntry = async (feedId, payload) => {
    calls.push({ name: "importEntry", args: [feedId, payload] })
    return { alreadyThere: true, entryId: 55 }
  }
  deps.getEntry = async () => {
    calls.push({ name: "getEntry", args: [55] })
    return { id: 55, starred: true }
  }
  const save = createSaveSharedLink(deps)
  const result = await save({ url: "https://example.org/a", title: "" })
  assert.deepEqual(result, { outcome: "already-saved", entryId: 55 })
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["importEntry", "getEntry"],
  )
})

test("the text did not come: the story stays saved, with the outcome that says so", async () => {
  const calls = []
  const deps = makeDeps({ calls })
  deps.fetchContent = async () => {
    calls.push({ name: "fetchContent", args: [55] })
    throw Object.assign(new Error("no connection"), {
      name: "SafeRequestError",
      category: "network",
    })
  }
  const save = createSaveSharedLink(deps)
  const result = await save({ url: "https://example.org/a", title: "" })
  assert.deepEqual(result, { outcome: "saved-without-text", entryId: 55 })

  // The call answers, but the page has no readable text: same outcome.
  const emptyCalls = []
  const emptyDeps = makeDeps({ calls: emptyCalls })
  emptyDeps.fetchContent = async () => ({ content: " ".repeat(3) })
  const saveEmpty = createSaveSharedLink(emptyDeps)
  assert.deepEqual(await saveEmpty({ url: "https://example.org/a", title: "" }), {
    outcome: "saved-without-text",
    entryId: 55,
  })
})

test("removed before (400 on import): the outcome says the server does not take it again", async () => {
  const calls = []
  const deps = makeDeps({ calls })
  deps.importEntry = async () => {
    calls.push({ name: "importEntry", args: [9, { url: "https://example.org/a" }] })
    throw Object.assign(new Error("Request failed"), { name: "SafeRequestError", status: 400 })
  }
  const save = createSaveSharedLink(deps)
  const result = await save({ url: "https://example.org/a", title: "" })
  assert.deepEqual(result, { outcome: "removed" })
  assert.deepEqual(
    calls.map(({ name }) => name),
    ["importEntry", "serverFeeds"],
  )
})

test("no connection or refused on the import: the save itself rejects, so the sheet can retry", async () => {
  const calls = []
  const deps = makeDeps({ calls })
  deps.importEntry = async () => {
    throw Object.assign(new Error("Request failed"), {
      name: "SafeRequestError",
      category: "network",
    })
  }
  const save = createSaveSharedLink(deps)
  await assert.rejects(save({ url: "https://example.org/a", title: "" }), { category: "network" })
  deps.importEntry = async () => {
    throw Object.assign(new Error("Request failed"), { name: "SafeRequestError", status: 500 })
  }
  await assert.rejects(save({ url: "https://example.org/a", title: "" }), { status: 500 })
})

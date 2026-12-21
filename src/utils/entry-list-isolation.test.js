import assert from "node:assert/strict"
import test from "node:test"

const { isolateEntryList, requireUsablePage } = await import(
  new URL("entry-list-isolation.js", import.meta.url)
)

const network = Object.assign(new Error("network"), { name: "FetchError" })
const simulate = (limit, bad, offset = 0) => {
  const rows = Array.from({ length: limit + offset }, (_, index) => index)
  return isolateEntryList(
    (start, size) => {
      const entries = rows.slice(start, start + size)
      if (entries.some((id) => bad.includes(id))) {
        throw network
      }
      return { entries, total: rows.length }
    },
    offset,
    limit,
  )
}

test("isolates single and multiple failures in order, including nonzero offsets", async () => {
  for (const limit of [2, 7, 20, 100, 250, 257, 512, 1000]) {
    for (const index of [0, Math.floor(limit / 2), limit - 1]) {
      const page = await simulate(limit, [index + 4], 4)
      assert.deepEqual(
        page.entries,
        Array.from({ length: limit }, (_, i) => i + 4).filter((id) => id !== index + 4),
      )
      assert.equal(page.skippedCount, 1)
      assert.equal(page.total, limit + 4)
      assert.equal(page.consumedCount, limit)
    }
  }
  const large = await simulate(1000, [0, 499])
  assert.equal(large.entries.length, 998)
  assert.equal(large.skippedCount, 2)
  const pair = await simulate(8, [1, 3])
  assert.equal(pair.skippedCount, 2)
  assert.deepEqual(pair.entries, [0, 2, 4, 5, 6, 7])
})
test("outages and exhausted budgets preserve the initial error and stop", async () => {
  for (const [limit, expected] of [
    [1000, 3],
    [1024, 41],
  ]) {
    let calls = 0
    await assert.rejects(
      isolateEntryList(
        (start) => {
          calls += 1
          if (limit === 1000 || start < 512) {
            throw calls === 1 ? network : Object.assign(new Error("probe"), { name: "FetchError" })
          }
          return { entries: [start], total: limit }
        },
        0,
        limit,
      ),
      (error) => error === network,
    )
    assert.equal(calls, expected)
  }
  assert.throws(() => requireUsablePage({ entries: [], skippedCount: 20 }), {
    category: "invalid-response",
  })
})
test("offline, singletons and HTTP failures never split", async () => {
  for (const status of [401, 403, 429, 500, 503, null, 0]) {
    let calls = 0
    const failure = status ? { status } : network
    await assert.rejects(
      isolateEntryList(
        () => {
          calls += 1
          throw failure
        },
        0,
        status === 0 ? 1 : 20,
        () => status === null,
      ),
      (error) => error === failure,
    )
    assert.equal(calls, 1)
  }
})

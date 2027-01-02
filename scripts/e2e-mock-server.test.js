import assert from "node:assert/strict"
import { get } from "node:http"
import test from "node:test"

// eslint-disable-next-line import/no-relative-parent-imports -- the synthetic server under test, through the package import map.
import createMockMiniflux from "#e2e/support/mock-miniflux.js"

test("the synthetic Miniflux keeps an idle connection for longer than a scenario runs", async () => {
  const mock = createMockMiniflux({ port: 0 })
  await mock.listen()
  try {
    const answer = await new Promise((resolve, reject) => {
      const url = `http://127.0.0.1:${mock.server.address().port}/v1/version`
      get(url, { headers: { connection: "keep-alive" } }, resolve).on("error", reject)
    })
    answer.resume()
    const seconds = Number(/timeout=(\d+)/.exec(answer.headers["keep-alive"])?.[1])

    // Node's own 5 seconds let the close cross a request of route.fetch: "read ECONNRESET".
    assert.ok(seconds >= 160, `the server closes an idle connection after ${seconds} s`)
  } finally {
    mock.server.closeAllConnections()
    await mock.close()
  }
})

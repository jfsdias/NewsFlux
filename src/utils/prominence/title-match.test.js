import test from "node:test"
import assert from "node:assert/strict"
import { buildCrossFeedIndex, crossFeedFacts } from "./title-match.js"
test("matches distinct recent sources only", () => {
  const a = {
    feed_id: 1,
    title: "Câmara aprova reforma tributária em segundo turno",
    published_at: new Date().toISOString(),
  }
  const b = {
    ...a,
    feed_id: 2,
    status: "read",
    title: "Reforma tributária é aprovada em segundo turno pela Câmara",
  }
  const facts = (entry, ...others) => crossFeedFacts(entry, buildCrossFeedIndex(others))
  assert.deepEqual(facts(a, b, b), { otherSources: 1, readElsewhere: true })
  assert.equal(facts(a, a).otherSources, 0)
  assert.equal(
    facts(a, { ...b, published_at: new Date(Date.now() - 80 * 3600000).toISOString() })
      .otherSources,
    0,
  )
  const short = { ...a, title: "three significant words" }
  assert.equal(facts(short, { ...short, feed_id: 2 }).otherSources, 0)
})

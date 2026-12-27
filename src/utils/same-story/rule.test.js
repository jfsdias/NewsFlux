/* eslint-disable import/extensions -- Node ESM unit tests require explicit extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  isOwnPiece,
  isSameStory,
  isVideoSource,
  SAME_STORY_MAX_AGE_MS,
  SAME_STORY_MAX_NEAR,
  SAME_STORY_MIN_COSINE,
  SAME_STORY_MIN_HEADLINE_SIMILARITY,
  SAME_STORY_MIN_SCORE,
} from "./rule.js"

const BASE_TIME = Date.parse("2026-12-26T12:00:00.000Z")
const isoAt = (offsetHours) => new Date(BASE_TIME + offsetHours * 3_600_000).toISOString()

const feedA = {
  id: 1,
  title: "Morning Lantern",
  site_url: "https://lantern.example.invalid",
  feed_url: "https://lantern.example.invalid/rss",
}
const feedB = {
  id: 2,
  title: "Harbour Notes",
  site_url: "https://harbour.example.invalid",
  feed_url: "https://harbour.example.invalid/feed.xml",
}

const makeEntry = (overrides = {}) => ({
  id: 101,
  feed_id: 1,
  title: "City opens waterfront library after three years of work",
  published_at: isoAt(0),
  ...overrides,
})

const makeOther = (overrides = {}) => ({
  feed_id: 2,
  published_at: isoAt(2),
  title: "Waterfront library opens to residents after three years",
  score: 5,
  cosine: 0.75,
  near: 0,
  ...overrides,
})

const check = (options = {}) =>
  isSameStory({
    entry: makeEntry(),
    entryFeed: feedA,
    entryNear: 0,
    other: makeOther(),
    otherFeed: feedB,
    ...options,
  })

test("constants match measured thresholds", () => {
  assert.equal(SAME_STORY_MAX_AGE_MS, 72 * 3_600_000)
  assert.equal(SAME_STORY_MIN_SCORE, 5)
  assert.equal(SAME_STORY_MIN_COSINE, 0.75)
  assert.equal(SAME_STORY_MIN_HEADLINE_SIMILARITY, 0.3)
  assert.equal(SAME_STORY_MAX_NEAR, 10)
})

test("passes when all conditions hold at exact edges", () => {
  assert.equal(check(), true)
  // Exact 72 h apart, score 5, cosine 0.75, near 9 for both.
  assert.equal(
    check({
      entryNear: 9,
      other: makeOther({ published_at: isoAt(72), score: 5, cosine: 0.75, near: 9 }),
    }),
    true,
  )
  assert.equal(
    check({
      other: makeOther({ published_at: isoAt(-72), score: 5, cosine: 0.75, near: 9 }),
    }),
    true,
  )
})

test("rejects different-feed rule violations", () => {
  assert.equal(
    check({
      other: makeOther({ feed_id: 1 }),
      otherFeed: feedA,
    }),
    false,
  )
})

test("rejects pairs more than 72 hours apart", () => {
  assert.equal(
    check({
      other: makeOther({ published_at: new Date(BASE_TIME + 72 * 3_600_000 + 1).toISOString() }),
    }),
    false,
  )
  assert.equal(
    check({
      other: makeOther({ published_at: new Date(BASE_TIME - 72 * 3_600_000 - 1).toISOString() }),
    }),
    false,
  )
})

test("enforces score >= 5 edge (5 passes, 4.99 fails)", () => {
  assert.equal(check({ other: makeOther({ score: 5 }) }), true)
  assert.equal(check({ other: makeOther({ score: 4.99 }) }), false)
})

test("enforces cosine >= 0.75 OR headlineSimilarity >= 0.3 edges", () => {
  // Paraphrase with no shared lexical similarity: cosine 0.75 passes, 0.749 fails.
  const entry = makeEntry({ title: "Central bank raises benchmark rate" })
  const paraphrase = makeOther({
    title: "Monetary authority tightens borrowing costs",
    cosine: 0.75,
  })
  assert.equal(check({ entry, other: paraphrase }), true)
  assert.equal(check({ entry, other: { ...paraphrase, cosine: 0.749 } }), false)

  // Low cosine, but headlineSimilarity >= 0.3 passes; < 0.3 fails (exact 0.3 edge).
  const edgeA = makeEntry({
    title: "open 42 bridge delta echo foxtrot golf sierra tango uniform",
  })
  const edgeB = makeOther({
    title: "announce juliet kilo open lima 42 mike oscar bridge papa",
    cosine: 0.5,
  })
  assert.equal(check({ entry: edgeA, other: edgeB }), true)

  const belowEdgeB = makeOther({
    title: "announce juliet kilo open lima 42 mike oscar bridge papa quebec",
    cosine: 0.5,
  })
  assert.equal(check({ entry: edgeA, other: belowEdgeB }), false)
})

test("vetoes pairs with headlineConflict even when score and cosine are high", () => {
  assert.equal(
    check({
      entry: makeEntry({ title: "Fire destroys warehouse in Easton" }),
      other: makeOther({
        title: "Fire destroys school in Easton",
        score: 9,
        cosine: 0.95,
      }),
    }),
    false,
  )
  assert.equal(
    check({
      entry: makeEntry({ title: "Bridge collapse leaves 3 injured in northern district" }),
      other: makeOther({
        title: "Bridge collapse leaves 5 injured in northern district",
        score: 9,
        cosine: 0.95,
      }),
    }),
    false,
  )
})

test("enforces near < 10 edge (9 passes, 10 fails) for both entry and other", () => {
  assert.equal(check({ entryNear: 9, other: makeOther({ near: 9 }) }), true)
  assert.equal(check({ entryNear: 10, other: makeOther({ near: 0 }) }), false)
  assert.equal(check({ entryNear: 0, other: makeOther({ near: 10 }) }), false)
})

test("rejects outlet own-piece titles including accented Portuguese words", () => {
  for (const title of [
    "Pocket Radio review: battery lasts a month",
    "Reviews of the newest folding phones",
    "Reviewed: the quietest commuter bike",
    "Reviewer notes on the flagship tablet",
    "Hands-on with the new e-reader",
    "Hands on the solar charger",
    "Unboxing the portable monitor",
    "Unboxings from the winter show",
    "First impressions from the test track",
    "Primeiras impressões sobre o novo trem",
    "Weekly roundup of city transit",
    "Ask me anything about home baking",
    "Five tips for winter cycling",
    "Dicas para economizar energia no verão",
    "Ten things to know before buying",
    "How to repair a leaking faucet",
    "Como usar o novo bilhete digital",
    "Como fazer pão de fermentação natural",
    "Como assistir ao eclipse lunar",
    "Is the electric ferry worth it",
    "Será que o novo plano vale a pena",
    "Everything we know about the subway line",
    "Everything new in the latest release",
    "Tudo sobre a reforma do porto",
    "Tudo o que muda no transporte público",
    "Acompanhe ao vivo a sessão no plenário",
    "Pré-jogo: escalações e arbitragem da final",
    "Pre-jogo: análise das equipes",
    "Pós-jogo: coletiva do treinador",
    "Opinião: a cidade precisa de mais árvores",
    "Opiniao sobre a nova ciclovia",
    "Entrevista com a diretora do museu",
    "Interview with the harbour engineer",
    "A day with the night ferry crew",
  ]) {
    assert.equal(isOwnPiece(title), true, title)
    assert.equal(isOwnPiece(title.normalize("NFD")), true, `decomposed: ${title}`)
    assert.equal(
      check({ entry: makeEntry({ title }), other: makeOther({ title: `${title} today` }) }),
      false,
      `entry own piece: ${title}`,
    )
    assert.equal(check({ other: makeOther({ title }) }), false, `other own piece: ${title}`)
  }

  // Whole-word check: partial matches inside another word must NOT trigger.
  assert.equal(isOwnPiece("Preview of the waterfront library exhibition"), false)
  assert.equal(isOwnPiece("City reviews board appointments"), true)
  assert.equal(isOwnPiece("City previews waterfront library"), false)
})

test("rejects YouTube and youtu.be video feeds and subdomains", () => {
  for (const url of [
    "https://youtube.com/feeds/videos.xml?channel_id=1",
    "https://www.youtube.com/@channel",
    "https://m.youtube.com/channel/abc",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://sub.youtu.be/watch",
  ]) {
    assert.equal(isVideoSource({ feed_url: url, site_url: "https://example.invalid" }), true, url)
    assert.equal(
      isVideoSource({ feed_url: "https://example.invalid/rss", site_url: url }),
      true,
      url,
    )
  }
  assert.equal(
    isVideoSource({
      feed_url: "https://notyoutube.com/rss",
      site_url: "https://myyoutu.be/site",
    }),
    false,
  )
  assert.equal(
    check({
      entryFeed: { ...feedA, feed_url: "https://www.youtube.com/feeds/videos.xml?channel_id=1" },
    }),
    false,
  )
  assert.equal(
    check({
      otherFeed: { ...feedB, site_url: "https://youtu.be/abc" },
    }),
    false,
  )
})

test("missing data never counts as same story", () => {
  assert.equal(check({ entry: null }), false)
  assert.equal(check({ other: null }), false)
  assert.equal(check({ entryFeed: null }), false)
  assert.equal(check({ otherFeed: null }), false)
  assert.equal(check({ entryNear: undefined }), false)
  assert.equal(check({ entryNear: null }), false)
  assert.equal(check({ entryNear: Number.NaN }), false)
  assert.equal(check({ entry: makeEntry({ title: "" }) }), false)
  assert.equal(check({ entry: makeEntry({ title: null }) }), false)
  assert.equal(check({ entry: makeEntry({ published_at: "" }) }), false)
  assert.equal(check({ entry: makeEntry({ published_at: undefined }) }), false)
  assert.equal(check({ other: makeOther({ title: "" }) }), false)
  assert.equal(check({ other: makeOther({ published_at: "not-a-date" }) }), false)
  assert.equal(check({ other: makeOther({ score: undefined }) }), false)
  assert.equal(check({ other: makeOther({ score: null }) }), false)
  assert.equal(check({ other: makeOther({ cosine: undefined }) }), false)
  assert.equal(check({ other: makeOther({ cosine: null }) }), false)
  assert.equal(check({ other: makeOther({ near: undefined }) }), false)
  assert.equal(check({ other: makeOther({ near: null }) }), false)
  assert.equal(check({ other: makeOther({ feed_id: undefined }) }), false)
  assert.equal(check({ entry: makeEntry({ feed_id: undefined }) }), false)
})

/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import getArticleCardCoverGeometry from "./article-card-cover-geometry.js"

const WIDE = { src: "https://example.com/wide.jpg", width: 1200, height: 675 }
const SQUARE = { src: "https://example.com/square.jpg", width: 800, height: 800 }
const SMALL = { src: "https://example.com/small.jpg", width: 200, height: 100 }
const UNSIZED = { src: "https://example.com/unsized.jpg" }

test("auto: sized wide images are banners with their own ratio", () => {
  assert.deepEqual(getArticleCardCoverGeometry(WIDE, "auto"), {
    aspectRatio: 1200 / 675,
    isWideImage: true,
  })
})

test("auto: square and thumbnail-sized images stay thumbnails", () => {
  assert.equal(getArticleCardCoverGeometry(SQUARE, "auto").isWideImage, false)
  assert.equal(getArticleCardCoverGeometry(SMALL, "auto").isWideImage, false)
})

test("auto: unsized images are decided up front, never after the load", () => {
  assert.deepEqual(getArticleCardCoverGeometry(UNSIZED, "auto"), {
    aspectRatio: null,
    isWideImage: false,
  })
  assert.equal(
    getArticleCardCoverGeometry({ ...UNSIZED, kind: "figure-image" }, "auto").isWideImage,
    true,
  )
  assert.equal(
    getArticleCardCoverGeometry({ ...UNSIZED, isFeedPreferred: true }, "auto").isWideImage,
    true,
  )
})

test("banner and thumbnail modes ignore the image size", () => {
  assert.equal(getArticleCardCoverGeometry(SQUARE, "banner").isWideImage, true)
  assert.equal(getArticleCardCoverGeometry(UNSIZED, "banner").isWideImage, true)
  assert.equal(getArticleCardCoverGeometry(WIDE, "thumbnail").isWideImage, false)
})

test("no cover means no banner", () => {
  assert.deepEqual(getArticleCardCoverGeometry(undefined, "auto"), {
    aspectRatio: null,
    isWideImage: false,
  })
  assert.deepEqual(getArticleCardCoverGeometry({ src: "" }, "banner"), {
    aspectRatio: null,
    isWideImage: false,
  })
})

test("the geometry depends only on metadata, so it is stable across renders", () => {
  const first = getArticleCardCoverGeometry(WIDE, "auto")
  const second = getArticleCardCoverGeometry({ ...WIDE }, "auto")
  assert.deepEqual(first, second)
})

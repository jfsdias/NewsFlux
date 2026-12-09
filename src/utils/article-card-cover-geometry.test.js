/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import getArticleCardCoverGeometry from "./article-card-cover-geometry.js"
import { EDITORIAL_IMAGE_CLASSES, getEditorialImageClass } from "./editorial-layout.js"

const WIDE = { src: "https://example.com/wide.jpg", width: 1200, height: 675 }
const SQUARE = { src: "https://example.com/square.jpg", width: 800, height: 800 }
const SMALL = { src: "https://example.com/small.jpg", width: 200, height: 100 }
const UNSIZED_PRIMARY = { src: "https://example.com/photo.jpg", kind: "content-image" }
const UNSIZED_LOGO = { src: "https://example.com/logo.png", kind: "content-image" }
const URL_SIZED = { src: "https://example.com/photo-1200x800.jpg", kind: "content-image" }

test("auto: sized wide images are banners with their own ratio", () => {
  assert.deepEqual(getArticleCardCoverGeometry([WIDE], "auto"), {
    aspectRatio: 1200 / 675,
    isWideImage: true,
  })
})

test("auto: square and small images stay thumbnails", () => {
  assert.equal(getArticleCardCoverGeometry([SQUARE], "auto").isWideImage, false)
  assert.equal(getArticleCardCoverGeometry([SMALL], "auto").isWideImage, false)
})

test("auto: unsized primary images are banners unless something says they are small", () => {
  assert.deepEqual(getArticleCardCoverGeometry([UNSIZED_PRIMARY], "auto"), {
    aspectRatio: null,
    isWideImage: true,
  })
  assert.equal(getArticleCardCoverGeometry([UNSIZED_LOGO], "auto").isWideImage, false)
})

test("the banner ratio falls back to the URL size hint, then to the CSS 16:9", () => {
  assert.deepEqual(getArticleCardCoverGeometry([URL_SIZED], "auto"), {
    aspectRatio: 1.5,
    isWideImage: true,
  })
  assert.equal(getArticleCardCoverGeometry([UNSIZED_PRIMARY], "banner").aspectRatio, null)
})

test("auto agrees with the editorial classifier", () => {
  for (const cover of [WIDE, SQUARE, SMALL, UNSIZED_PRIMARY, UNSIZED_LOGO, URL_SIZED]) {
    assert.equal(
      getArticleCardCoverGeometry([cover], "auto").isWideImage,
      getEditorialImageClass({ coverCardCandidates: [cover] }) === EDITORIAL_IMAGE_CLASSES.STRONG,
      cover.src,
    )
  }
})

test("banner and thumbnail modes ignore the image size", () => {
  assert.equal(getArticleCardCoverGeometry([SQUARE], "banner").isWideImage, true)
  assert.equal(getArticleCardCoverGeometry([UNSIZED_LOGO], "banner").isWideImage, true)
  assert.equal(getArticleCardCoverGeometry([WIDE], "thumbnail").isWideImage, false)
})

test("no cover means no banner", () => {
  assert.deepEqual(getArticleCardCoverGeometry([], "auto"), {
    aspectRatio: null,
    isWideImage: false,
  })
  assert.deepEqual(getArticleCardCoverGeometry([{ src: "" }], "banner"), {
    aspectRatio: null,
    isWideImage: false,
  })
  assert.deepEqual(getArticleCardCoverGeometry(undefined, "auto"), {
    aspectRatio: null,
    isWideImage: false,
  })
})

test("the geometry depends only on the candidates' metadata, never on a loaded image", () => {
  assert.deepEqual(
    getArticleCardCoverGeometry([WIDE, SQUARE], "auto"),
    getArticleCardCoverGeometry([{ ...WIDE }, { ...SQUARE }], "auto"),
  )
})

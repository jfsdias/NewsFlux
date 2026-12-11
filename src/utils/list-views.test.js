/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  getColumnLayoutColumns,
  getListColumns,
  getRowThumbnailSize,
  getTileColumns,
  isRailWindowClass,
  pickHeroImage,
} from "./list-views.js"
import { getMediaLabel, splitMediaMinutes } from "./media-label.js"

test("Column layout goes two-up from an 840px list", () => {
  assert.equal(getColumnLayoutColumns(839), 1)
  assert.equal(getColumnLayoutColumns(840), 2)
  // The open Duo: 951 minus the 80px navigation rail.
  assert.equal(getColumnLayoutColumns(871), 2)
  assert.equal(getColumnLayoutColumns(598), 1)
  assert.equal(getColumnLayoutColumns(), 1)
})

test("Card layout fits tiles of at least 240px, three at most", () => {
  // 951 (871 list, 20px padding, 68px rail gutter) → 3; 678 → 2; 466 → 1.
  assert.equal(getTileColumns(871 - 20 - 68), 3)
  assert.equal(getTileColumns(598 - 20 - 68), 2)
  assert.equal(getTileColumns(446), 1)
  assert.equal(getTileColumns(2000), 3)
  assert.equal(getTileColumns(0), 1)
})

test("a vertical fold always gets one column per half", () => {
  for (const layout of ["column", "card"]) {
    assert.equal(
      getListColumns({ availableWidth: 300, layout, listWidth: 400, spansFold: true }),
      2,
    )
  }
  assert.equal(getListColumns({ availableWidth: 900, layout: "list", listWidth: 900 }), 1)
  assert.equal(getListColumns({ availableWidth: 900, layout: "editorial", listWidth: 900 }), 1)
  assert.equal(getListColumns({ availableWidth: 783, layout: "card", listWidth: 871 }), 3)
  assert.equal(getListColumns({ availableWidth: 783, layout: "column", listWidth: 871 }), 2)
})

test("row thumbnails shrink on phones", () => {
  assert.equal(getRowThumbnailSize(false), 104)
  assert.equal(getRowThumbnailSize(true), 88)
})

test("the rail replaces the scattered controls everywhere but upright phones", () => {
  assert.equal(isRailWindowClass("COMPACT"), false)
  assert.equal(isRailWindowClass("MEDIUM"), true)
  assert.equal(isRailWindowClass("DESKTOP"), true)
  assert.equal(isRailWindowClass(), false)
})

test("the hero image is the newest entry that has one", () => {
  const entries = [
    { id: 1, published_at: "2026-12-10T08:00:00Z", coverSource: "a.png" },
    { id: 2, published_at: "2026-12-10T10:00:00Z", coverSource: null },
    { id: 3, published_at: "2026-12-10T09:00:00Z", coverCardCandidates: [{ src: "c.png" }] },
    { id: 4, published_at: "not a date", coverSource: "d.png" },
  ]
  assert.deepEqual(pickHeroImage(entries), { entryId: 3, src: "c.png" })
  assert.equal(pickHeroImage([{ id: 5, published_at: "2026-12-10T10:00:00Z" }]), null)
  assert.equal(pickHeroImage(), null)
})

test("media labels come from audio and video enclosures", () => {
  const audio = {
    reading_time: 4,
    enclosures: [{ url: "https://x.invalid/a.mp3", mime_type: "audio/mpeg", duration: 2580 }],
  }
  assert.deepEqual(getMediaLabel(audio), { kind: "podcast", minutes: 43 })

  const video = {
    reading_time: 7,
    enclosures: [{ url: "https://x.invalid/v.mp4", mime_type: "video/mp4" }],
  }
  assert.deepEqual(getMediaLabel(video), { kind: "video", minutes: 7 })

  const prepared = {
    reading_time: 0,
    attachments: { primaryMedia: { kind: "video", url: "https://x.invalid/v.mp4" } },
  }
  assert.deepEqual(getMediaLabel(prepared), { kind: "video", minutes: null })

  const short = { enclosures: [{ url: "u", mime_type: "audio/ogg", duration: 20 }] }
  assert.deepEqual(getMediaLabel(short), { kind: "podcast", minutes: 1 })

  assert.equal(getMediaLabel({ enclosures: [{ url: "u", mime_type: "image/png" }] }), null)
  assert.equal(getMediaLabel({ enclosures: [{ mime_type: "audio/mpeg" }] }), null)
  assert.equal(getMediaLabel({}), null)
})

test("media lengths split into hours and minutes", () => {
  assert.deepEqual(splitMediaMinutes(43), { hours: 0, minutes: 43 })
  assert.deepEqual(splitMediaMinutes(72), { hours: 1, minutes: 12 })
  assert.deepEqual(splitMediaMinutes(60), { hours: 1, minutes: 0 })
  assert.equal(splitMediaMinutes(0), null)
  assert.equal(splitMediaMinutes(null), null)
})

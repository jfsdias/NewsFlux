import { readFile } from "node:fs/promises"
import path from "node:path"

import { expect, test } from "./support/fixtures.js"

/*
 * READER-VIDEO — a video that comes in parts (HLS), as the ones of Bluesky do: the feed only has its
 * thumbnail, and the reader puts the player there.
 *
 * The clip has no sound and two plain colours: its first bytes describe it, the others are the video.
 */

const CLIP = path.join(import.meta.dirname, "support", "stream.mp4")
const DESCRIPTION_BYTES = 731
const PLAYLIST = `#EXTM3U
#EXT-X-VERSION:7
#EXT-X-TARGETDURATION:3
#EXT-X-PLAYLIST-TYPE:VOD
#EXT-X-MAP:URI="start.mp4"
#EXTINF:2.5,
part.m4s
#EXT-X-ENDLIST
`
const THUMBNAIL = "https://video.bsky.app/watch/invented/thumbnail.jpg"
const STORY = `<p>An invented story.</p><figure><img src="${THUMBNAIL}"></figure>`
const VIDEO = "https://media.invalid/clip.mp4"
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#256"/></svg>`

test("READER-VIDEO-1-420: a video that comes in parts plays to its end", async ({
  mock,
  openApp,
}) => {
  const clip = await readFile(CLIP)
  const { context, page } = await openApp({
    path: null,
    width: 420,
    height: 912,
    touch: true,
    settings: { markReadBy: "manually" },
  })
  const entry = await mock.json("/v1/entries/1")
  await context.route(`${mock.url}/v1/entries/1`, (route) =>
    route.fulfill({ json: { ...entry, content: STORY } }),
  )
  const files = {
    "thumbnail.jpg": { contentType: "image/svg+xml", body: PICTURE },
    "playlist.m3u8": { contentType: "application/vnd.apple.mpegurl", body: PLAYLIST },
    "start.mp4": { contentType: "video/mp4", body: clip.subarray(0, DESCRIPTION_BYTES) },
    "part.m4s": { contentType: "video/mp4", body: clip.subarray(DESCRIPTION_BYTES) },
  }
  await context.route("https://video.bsky.app/**", async (route) => {
    const file = files[new URL(route.request().url()).pathname.split("/").at(-1)]
    await (file
      ? route.fulfill({ ...file, headers: { "access-control-allow-origin": "*" } })
      : route.abort())
  })
  await page.goto("/all/entry/1")

  // The opening shows the thumbnail, and the player is in the text all the same.
  await expect(page.getByTestId("immersive-hero")).toHaveAttribute("data-image", "loaded")
  await expect(page.locator(".imm-hero__image")).toHaveAttribute("src", THUMBNAIL)
  const video = page.locator(".article-body video")
  await video.scrollIntoViewIfNeeded()
  // The app puts the parts together (hls.js): the address of the stream, there from the start, goes.
  await expect.poll(() => video.evaluate(({ currentSrc }) => currentSrc)).toMatch(/^blob:/)
  const state = () =>
    video.evaluate(({ currentTime, duration, ended, error, videoWidth }) => ({
      currentTime,
      duration,
      ended,
      error: error?.message ?? null,
      videoWidth,
    }))
  await expect.poll(state).toMatchObject({ videoWidth: 64, error: null, ended: false })
  const { duration } = await state()
  expect(duration).toBeGreaterThan(2)
  expect(duration).toBeLessThan(3)

  await page.locator(".article-body .plyr__control--overlaid").tap()
  await expect.poll(state).toMatchObject({ ended: true, error: null })
})

// Plyr would ask its own site for the drawings of the buttons, and for a blank video on closing.
// A device that never reached that site (blocked in the network, or offline) had every button empty.
test("READER-VIDEO-2-420: the player draws its buttons with no other site", async ({
  mock,
  openApp,
}) => {
  const clip = await readFile(CLIP)
  const { context, page } = await openApp({
    path: "/all",
    width: 420,
    height: 912,
    touch: true,
    settings: { markReadBy: "manually" },
  })
  const entry = await mock.json("/v1/entries/1")
  await context.route(`${mock.url}/v1/entries/1`, (route) =>
    route.fulfill({
      json: { ...entry, content: `<p>An invented story.</p><video src="${VIDEO}"></video>` },
    }),
  )
  const asked = new Set()
  await context.route(/^https:/u, async (route) => {
    const url = route.request().url()
    asked.add(url)
    await (url === VIDEO ? route.fulfill({ contentType: "video/mp4", body: clip }) : route.abort())
  })
  await page.goto("/all/entry/1")

  const player = page.locator(".article-body .plyr")
  const drawings = player.locator("button svg:visible")
  await expect(player.locator(".plyr__control--overlaid")).toBeVisible()
  await expect
    .poll(() =>
      drawings.evaluateAll((all) => ({
        some: all.length > 5,
        empty: all.filter((drawing) => drawing.getBBox().width === 0).length,
      })),
    )
    .toEqual({ some: true, empty: 0 })

  // A player that closes lets go of its video by asking for another address: wait for that answer.
  const video = await player.locator("video").elementHandle()
  await page.getByRole("button", { name: "Back to list" }).tap()
  await expect(player).toHaveCount(0)
  await expect.poll(() => video.evaluate(({ error }) => error?.code)).toBe(4)
  expect([...asked]).toEqual([VIDEO])
})

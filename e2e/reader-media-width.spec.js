import { expect, test } from "./support/fixtures.js"

/*
 * READER-MEDIA — what is wider than the text column of the reader.
 *
 *  1. Edge-to-edge images: a large photo goes from one edge of the reader to the other, and is whole.
 *  2. Everything else stays in the column: tables and code scroll by themselves, long addresses
 *     break, photos, players and videos shrink. The story never moves sideways.
 */

const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#256"/></svg>`
const photo = (name) =>
  `<img src="https://img.invalid/${name}.svg" width="1600" height="900" alt="">`
const cells = (tag) =>
  `<tr>${Array.from({ length: 12 }, (_, index) => `<${tag}>Column ${index + 1}</${tag}>`).join("")}</tr>`

// Only what Miniflux lets through: no styles, and sizes on photos, players and videos alone.
const STORY = [
  "<p>Lead of an invented story.</p>",
  `<figure>${photo("large")}<figcaption>Caption</figcaption></figure>`,
  `<ul><li>In a list ${photo("listed")}</li></ul>`,
  `<p><a href="https://example.invalid/x">https://example.invalid/${"longsegment".repeat(20)}</a></p>`,
  `<table><thead>${cells("th")}</thead><tbody>${cells("td")}</tbody></table>`,
  `<pre><code>${"const invented = 'a long line of code'; ".repeat(8)}</code></pre>`,
  '<iframe src="https://www.youtube.com/embed/invented" width="1280" height="720"></iframe>',
  '<video src="https://img.invalid/clip.mp4" width="1920" height="1080" controls></video>',
  "<p>End of the story.</p>",
].join("")

const openStory = async (
  openApp,
  mock,
  { width, height, immersive, edgeToEdge = false, offline = false },
) => {
  const { context, page } = await openApp({
    path: null,
    width,
    height,
    touch: true,
    settings: {
      markReadBy: "manually",
      immersiveReader: immersive,
      edgeToEdgeImages: edgeToEdge,
    },
  })
  if (offline) {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false })
    })
  }
  const entry = await mock.json("/v1/entries/1")
  // The first photo opens the immersive story, above the text.
  const content = `<figure>${photo("opening")}</figure>${STORY}`
  await context.route(`${mock.url}/v1/entries/1`, (route) =>
    route.fulfill({ json: { ...entry, content } }),
  )
  await context.route("https://img.invalid/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: PHOTO }),
  )
  await context.route("https://www.youtube.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>player</p>" }),
  )
  await page.goto("/all/entry/1")
  await expect(page.locator(".article-body table")).toBeVisible()
  return page
}

const span = async (locator) => {
  const { left, right } = await locator.evaluate((node) => node.getBoundingClientRect().toJSON())
  return [Math.round(left), Math.round(right)]
}

const rightEdge = async (locator) => {
  const [, right] = await span(locator)
  return right
}

const bodyPhoto = (page, name) => page.locator(`.article-body img[src$="/${name}.svg"]`)

const expectNoSidewaysRoom = async (page) => {
  const room = await page
    .locator(".article-content .scroll-container")
    .evaluate((node) => node.scrollWidth - node.clientWidth)
  expect(room).toBe(0)
}

for (const { id, width, height, immersive } of [
  { id: "READER-MEDIA-1-420", width: 420, height: 912, immersive: true },
  // Wider than the bottom bar goes: the rail is on the right, and the text column off the middle.
  { id: "READER-MEDIA-1-540", width: 540, height: 900, immersive: true },
  { id: "READER-MEDIA-1-616", width: 616, height: 816, immersive: true },
  { id: "READER-MEDIA-1-420-classic", width: 420, height: 912, immersive: false },
]) {
  test(`${id}: an edge-to-edge photo is whole, from one edge of the reader to the other`, async ({
    mock,
    openApp,
  }) => {
    const page = await openStory(openApp, mock, { width, height, immersive, edgeToEdge: true })
    const large = bodyPhoto(page, "large")
    await large.scrollIntoViewIfNeeded()
    await expect.poll(() => span(large)).toEqual([0, width])
    // What is tapped to open the photo is the photo.
    expect(await span(large.locator("~ .image-overlay-button"))).toEqual([0, width])

    const textRight = await rightEdge(page.getByText("End of the story."))
    const listed = bodyPhoto(page, "listed")
    await listed.scrollIntoViewIfNeeded()
    await expect.poll(() => rightEdge(listed)).toBe(textRight)
    await expectNoSidewaysRoom(page)
  })
}

for (const { id, width, height, immersive } of [
  { id: "READER-MEDIA-2-420", width: 420, height: 912, immersive: true },
  { id: "READER-MEDIA-2-466", width: 466, height: 678, immersive: true },
  { id: "READER-MEDIA-2-951", width: 951, height: 669, immersive: true },
  { id: "READER-MEDIA-2-420-classic", width: 420, height: 912, immersive: false },
]) {
  test(`${id}: nothing in a story is wider than its column, and what does not fit scrolls by itself`, async ({
    mock,
    openApp,
  }) => {
    const page = await openStory(openApp, mock, { width, height, immersive })
    const body = page.locator(".article-body")
    const player = body.locator("iframe")
    await player.scrollIntoViewIfNeeded()
    // The video's own controls are there: they stay in the column too.
    await expect(body.locator(".plyr__controls")).toBeAttached()
    await bodyPhoto(page, "large").scrollIntoViewIfNeeded()
    // The column is as wide as a paragraph: the body's own box also holds the side margins.
    const paragraph = page.getByText("End of the story.")
    const wide = () =>
      body.evaluate((node) => {
        const frame = node.querySelector(":scope > p:last-of-type").getBoundingClientRect()
        const isHeld = (element) => {
          const scroller = element.parentElement.closest(".article-table-scroll, pre, .code-block")
          return Boolean(scroller) && scroller.getBoundingClientRect().right <= frame.right + 0.5
        }
        return [...node.querySelectorAll("*")]
          .filter((element) => {
            const { left, right, width: size } = element.getBoundingClientRect()
            const isOut = right > frame.right + 0.5 || left < frame.left - 0.5
            return size > 0 && isOut && !isHeld(element)
          })
          .map((element) => `${element.tagName}.${element.className}`)
      })
    await expect.poll(wide).toEqual([])
    // Nor narrower: a large photo fills the column.
    await expect.poll(() => span(bodyPhoto(page, "large"))).toEqual(await span(paragraph))
    await expectNoSidewaysRoom(page)

    const table = body.locator(".article-table-scroll")
    const last = table.getByText("Column 12").last()
    await last.evaluate((node) => node.scrollIntoView({ inline: "end", block: "center" }))
    expect(await rightEdge(last)).toBeLessThanOrEqual(await rightEdge(table))
    await expectNoSidewaysRoom(page)

    if (id === "READER-MEDIA-2-420") {
      const firstOffline = await openStory(openApp, mock, {
        width,
        height,
        immersive,
        offline: true,
      })
      await firstOffline.getByText("End of the story.").scrollIntoViewIfNeeded()
      await expect(
        firstOffline.getByText("You're offline. This video plays when you're back."),
      ).toBeVisible()
      await expect(firstOffline.getByRole("button", { name: "Try again" })).toBeVisible()
    }
  })
}

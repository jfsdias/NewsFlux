import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"
import { heldIn, waitForCopy } from "./support/offline.js"

/* MEASURED — doubts of a code reading that a browser confirmed. */

// The red channel of the picture's pixel at each point.
const redAt = async (page, points) => {
  const shot = await page.screenshot({ scale: "css" })
  return page.evaluate(
    async ({ data, at }) => {
      const bytes = Uint8Array.from(atob(data), (character) => character.codePointAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")
      context.drawImage(bitmap, 0, 0)
      return at.map(([x, y]) => context.getImageData(x, y, 1, 1).data[0])
    },
    { data: shot.toString("base64"), at: points },
  )
}

test("MEASURED-SHADOW: in Catch up no shadow is cut in a straight line at the side of the page", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  const { page } = await openApp({
    path: "/catch-up",
    width: 420,
    height: 912,
    touch: true,
    settings: { markReadBy: "manually", themeMode: "light" },
  })
  const story = page.locator(".mag-story").first()
  await expect(story).toBeVisible()
  // In the gap under the lead: shaded in the middle, and bare where the page ends.
  await expect
    .poll(async () => {
      const lead = await story.evaluate((node) => node.getBoundingClientRect().toJSON())
      const y = Math.round(lead.bottom) + 4
      const [bare, side, middle] = await redAt(page, [
        [2, y],
        [Math.round(lead.left) + 1, y],
        [Math.round(lead.left + lead.width / 2), y],
      ])
      return { side: bare - side <= 2, middle: bare - middle > 10 }
    })
    .toEqual({ side: true, middle: true })
})

const unreadTotal = (unreads) => Object.values(unreads).reduce((sum, count) => sum + count, 0)

// The copy on the device: when its last sync ended and the unread total it holds.
const keptCopy = (page) =>
  page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open("newsflux-offline")
      open.addEventListener("success", () => resolve(open.result))
      open.addEventListener("error", () => reject(open.error))
    })
    const meta = database.transaction("meta").objectStore("meta")
    const [account, counters] = await Promise.all(
      ["account", "response:/v1/feeds/counters"].map(
        (key) =>
          new Promise((resolve) => {
            const request = meta.get(key)
            request.addEventListener("success", () => resolve(request.result))
          }),
      ),
    )
    database.close()
    const counts = Object.values(counters?.value.unreads ?? {})
    return {
      syncedAt: account?.value.syncedAt ?? 0,
      unread: counts.reduce((sum, count) => sum + count, 0),
    }
  })

test("MEASURED-COUNT: a story read without a connection is counted once after the sync", async ({
  mock,
  openApp,
}) => {
  const { context, page } = await openApp({
    path: "/all",
    width: 420,
    height: 912,
    touch: true,
    settings: { showStatus: "all" },
    serviceWorkers: "allow",
  })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  await waitForCopy(page)
  const serverUnread = async () => {
    const { unreads } = await mock.json("/v1/feeds/counters")
    return unreadTotal(unreads)
  }
  const before = await serverUnread()

  await context.setOffline(true)
  await cards(page).first().tap()
  await expect.poll(() => heldIn(page, "actions")).toBe(1)
  await page.getByRole("button", { name: "Back to list" }).first().tap()

  const { syncedAt } = await keptCopy(page)
  await context.setOffline(false)
  await expect
    .poll(async () => {
      const copy = await keptCopy(page)
      return copy.syncedAt
    })
    .toBeGreaterThan(syncedAt)
  await expect.poll(() => heldIn(page, "actions")).toBe(0)
  expect(await serverUnread()).toBe(before - 1)
  await expect.poll(() => keptCopy(page)).toMatchObject({ unread: before - 1 })
})

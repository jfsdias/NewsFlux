import { cards } from "./app.js"
import { expect } from "./fixtures.js"

// What the offline copy holds, or null before the app has created its database: opening it first
// would leave an empty one the app could not upgrade.
export const offlineCopy = (page) =>
  page.evaluate(async () => {
    const databases = await indexedDB.databases()
    if (!databases.some(({ name }) => name === "newsflux-offline")) {
      return null
    }
    const database = await new Promise((resolve, reject) => {
      const open = indexedDB.open("newsflux-offline")
      open.addEventListener("success", () => resolve(open.result))
      open.addEventListener("error", () => reject(open.error))
    })
    const count = (name) =>
      new Promise((resolve) => {
        const request = database.transaction(name).objectStore(name).count()
        request.addEventListener("success", () => resolve(request.result))
      })
    const metaKeys = new Promise((resolve) => {
      const request = database.transaction("meta").objectStore("meta").getAllKeys()
      request.addEventListener("success", () => resolve(request.result))
    })
    const [keys, entries, actions] = await Promise.all([
      metaKeys,
      count("entries"),
      count("actions"),
    ])
    const meta = keys.filter((key) => key !== "copyRevision").length
    database.close()
    return { meta, entries, actions }
  })

export const heldIn = async (page, name) => {
  const copy = await offlineCopy(page)
  return copy?.[name] ?? 0
}

// The copy is there once its own record is, written after the articles: a change made without a
// connection before that has nowhere to wait.
export const waitForCopy = (page) => expect.poll(() => heldIn(page, "meta")).toBeGreaterThan(0)

const PHONE = { width: 420, height: 912, touch: true }

// An app with a copy on the device.
export const openWithCopy = async (openApp) => {
  const { context, page } = await openApp({
    path: "/all",
    ...PHONE,
    // Read stories stay in the list, so it shows what the app holds about them.
    settings: { showStatus: "all" },
    // The offline copy is only kept under a controlling service worker.
    serviceWorkers: "allow",
  })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(cards(page).first()).toBeVisible()
  await waitForCopy(page)
  return { context, page }
}

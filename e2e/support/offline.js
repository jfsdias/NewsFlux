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
    const [meta, entries, actions] = await Promise.all(
      ["meta", "entries", "actions"].map((name) => count(name)),
    )
    database.close()
    return { meta, entries, actions }
  })

export const heldIn = async (page, name) => {
  const copy = await offlineCopy(page)
  return copy?.[name] ?? 0
}

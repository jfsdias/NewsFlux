import { collectEntryImages } from "./image-cache"

const DEFAULT_IMAGE_BUDGET_BYTES = 80 * 1024 * 1024
const FALLBACK_IMAGE_BUDGET_BYTES = 40 * 1024 * 1024
const MAX_IMAGE_DOWNLOADS_PER_SYNC = 400
const IMAGE_DOWNLOAD_CONCURRENCY = 4

// Keeps the images of the kept articles within a budget. Returns `syncImages`, which stops when
// `isCurrent` says that the copy it works for is gone.
const createImageSync = ({ imageCache, storage, now }) => {
  const getImageBudget = async (keptBytes) => {
    const estimate = await storage.estimate().catch(() => null)
    if (!estimate?.quota) {
      return FALLBACK_IMAGE_BUDGET_BYTES
    }
    // Leave half of the remaining origin quota to everything else.
    const free = Math.max(0, estimate.quota - (estimate.usage ?? 0))
    return Math.min(DEFAULT_IMAGE_BUDGET_BYTES, keptBytes + free / 2)
  }

  const syncImages = async (store, orderedEntries, isCurrent) => {
    const groups = new Map()
    for (const entry of orderedEntries) {
      for (const group of collectEntryImages(entry)) {
        const existing = groups.get(group.url)
        if (existing) {
          existing.entryIds.push(entry.id)
        } else {
          groups.set(group.url, { ...group, entryIds: [entry.id] })
        }
      }
    }

    const storedImages = await store.getAll("images")
    const stored = new Map(storedImages.map((record) => [record.url, record]))
    const unused = [...stored.values()].filter(({ url }) => !groups.has(url))
    await imageCache.remove(unused)
    await store.write("images", { remove: unused.map(({ url }) => url) })

    const keptBytes = [...stored.values()]
      .filter(({ url }) => groups.has(url))
      .reduce((total, { bytes }) => total + bytes, 0)
    const budget = await getImageBudget(keptBytes)
    const syncedAt = now()
    const keep = []
    const evict = []
    let total = 0
    let downloads = 0
    const pending = [...groups.values()]

    // Newest entries first: once the budget is reached, older images are dropped.
    while (pending.length > 0 && isCurrent()) {
      const batch = pending.splice(0, IMAGE_DOWNLOAD_CONCURRENCY)
      const results = await Promise.all(
        batch.map((group) => {
          if (stored.has(group.url)) {
            return stored.get(group.url)
          }
          if (total >= budget || downloads >= MAX_IMAGE_DOWNLOADS_PER_SYNC) {
            return null
          }
          downloads += 1
          return imageCache.download(group)
        }),
      )
      for (const [index, result] of results.entries()) {
        if (!result) {
          continue
        }
        if (total + result.bytes > budget) {
          evict.push(result)
          continue
        }
        total += result.bytes
        keep.push({ ...result, entryIds: batch[index].entryIds, lastUsedAt: syncedAt })
      }
    }

    if (!isCurrent()) {
      await imageCache.remove([...keep, ...evict].filter(({ url }) => !stored.has(url)))
      return
    }
    await imageCache.remove(evict)
    await store.write("images", { put: keep, remove: evict.map(({ url }) => url) })
  }

  return syncImages
}

export default createImageSync

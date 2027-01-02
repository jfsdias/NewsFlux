// What Settings says of the copy. `meta`: its record, or null when there is none.
const describeCopy = async ({ meta, entryCount, store, storage }) => {
  const [images, estimate, persisted] = await Promise.all([
    meta ? store.getAll("images") : [],
    storage.estimate().catch(() => null),
    storage.persisted().catch(() => false),
  ])
  return {
    entryCount,
    imageBytes: images.reduce((total, { bytes }) => total + bytes, 0),
    syncedAt: meta?.syncedAt ?? null,
    persisted,
    usage: estimate?.usage ?? null,
    quota: estimate?.quota ?? null,
  }
}

export default describeCopy

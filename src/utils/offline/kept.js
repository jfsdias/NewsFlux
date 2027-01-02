// What stays of the offline copy when the server refuses the key: only the changes waiting to be
// sent, marked by the record { server }, a digest of their server.
const KEPT_KEY = "kept"

const readValue = async (store, key) => {
  const record = await store.get("meta", key)
  return record?.value
}

// Drops all but what waits, when there is some and it belongs to the refused sign-in (`key` is its
// digest). False when nothing is to stay.
export const keepOnlyWaiting = async (store, { key, mark, imageCache }) => {
  const owner = await readValue(store, "account")
  const kept = await readValue(store, KEPT_KEY)
  const isOwn = owner ? owner.key === key : kept?.server === mark
  const waiting = await store.getAll("actions")
  if (!mark || !isOwn || waiting.length === 0) {
    return false
  }
  await imageCache.clear()
  await store.clear(["entries", "images"])
  const records = await store.getAll("meta")
  await store.write("meta", {
    put: [{ key: KEPT_KEY, value: { server: mark } }],
    remove: records.map((record) => record.key).filter((name) => name !== KEPT_KEY),
  })
  return true
}

// What was kept goes on with the next sign-in on its server, as a copy not yet synced; a sign-in on
// another server erases it. Returns that copy's meta record, or null.
export const takeKept = async (store, { key, server, digest, wipe }) => {
  const kept = await readValue(store, KEPT_KEY)
  if (!kept) {
    return null
  }
  if (kept.server !== (await digest(server))) {
    await wipe(store)
    return null
  }
  const meta = { key, syncedAt: null, version: "" }
  await store.write("meta", { put: [{ key: "account", value: meta }], remove: [KEPT_KEY] })
  return meta
}

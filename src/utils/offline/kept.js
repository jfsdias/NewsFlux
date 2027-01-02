// What stays of the offline copy when the server refuses the key: only the changes waiting to be
// sent, marked by the record { server }, a digest of their server.
const KEPT_KEY = "kept"

const readValue = async (store, key) => {
  const record = await store.get("meta", key)
  return record?.value
}

// The copy says which stories the app itself changed on the server (`changed_here`). Without it that
// change would pass for one of another device, and win over what waits. No time means: just send it.
const withoutOwnTimes = async (store, waiting) => {
  const stored = await Promise.all(waiting.map(({ entryId }) => store.get("entries", entryId)))
  return waiting
    .filter((_, index) => stored[index]?.entry.changed_here)
    .map((record) => ({ ...record, baseChangedAt: null }))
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
  await store.write("actions", { put: await withoutOwnTimes(store, waiting) })
  // Before anything is erased: closed half way, the app still finds what waits at the next sign-in.
  const records = await store.getAll("meta")
  await store.write("meta", {
    put: [{ key: KEPT_KEY, value: { server: mark } }],
    remove: records.map((record) => record.key).filter((name) => name !== KEPT_KEY),
  })
  await store.clear(["entries", "images"])
  await imageCache.clear()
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

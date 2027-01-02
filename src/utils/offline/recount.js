import { COUNTERS_PATH } from "./server-lists"

// Brings the unread counters of the copy up to date with these: { feedId, from, to }, by status.
const recount = async (store, moves) => {
  const moved = moves.filter(({ feedId, from, to }) => feedId !== null && from !== to)
  const key = `response:${COUNTERS_PATH}`
  const record = moved.length > 0 ? await store.get("meta", key) : null
  const counters = record?.value
  if (!counters) {
    return
  }
  const unreads = { ...counters.unreads }
  for (const { feedId, to } of moved) {
    unreads[feedId] = Math.max(0, (unreads[feedId] ?? 0) + (to === "unread" ? 1 : -1))
  }
  await store.write("meta", { put: [{ key, value: { ...counters, unreads } }] })
}

export default recount

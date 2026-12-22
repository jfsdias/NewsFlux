/* eslint-disable import/extensions -- Direct Node ESM tests require extensions. */
import { EDITORIAL_RULES, getEditorialImageClass } from "../editorial-layout.js"
import selectBlock from "./select-block.js"
// Removing one candidate shifts the nearest rank by at most one position.
// Sort once for the whole window, including stories outside Latest.
function pooledGate(entries, scores) {
  const pool = entries
    .map(({ id }) => scores.get(id)?.score)
    .filter(Number.isFinite)
    .toSorted((a, b) => a - b)
  if (pool.length < 10) {
    return () => null
  }
  const rank = Math.ceil((pool.length - 1) * 0.7) - 1
  return (score) => (score <= pool[rank] ? pool[rank + 1] : pool[rank])
}

export function createLatestSession() {
  const sealed = new Map()
  return (rows, entries, scores) => {
    const pending = rows.filter(({ entry }) => !sealed.has(entry.id))
    if (!pending.length) {
      return sealed
    }
    const gate = pooledGate(entries, scores)
    const { blockSize } = EDITORIAL_RULES
    let previous = sealed.get(rows[rows.indexOf(pending[0]) - 1]?.entry.id)
    for (let i = 0; i < pending.length; i += blockSize) {
      const block = pending.slice(i, i + blockSize).map(({ entry }) => entry)
      const records = new Map(
        block.map(({ id }) => {
          const record = scores.get(id)
          return [id, { ...record, gate: gate(record?.score) }]
        }),
      )
      const selected = new Map()
      selectBlock(block, records, EDITORIAL_RULES, "narrow", selected, previous?.type === "lead")
      for (const entry of block) {
        previous = {
          type: selected.get(entry.id),
          image: getEditorialImageClass(entry),
          prominence: records.get(entry.id),
        }
        sealed.set(entry.id, previous)
      }
    }
    return sealed
  }
}

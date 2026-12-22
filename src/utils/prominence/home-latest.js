/* eslint-disable import/extensions, import/no-relative-parent-imports -- Native Node tests use ESM. */
import { EDITORIAL_RULES, getEditorialImageClass } from "../editorial-layout.js"

import selectBlock from "./select-block.js"

// Removing one candidate shifts the nearest rank by at most one position.
// Sort once for the whole window, including stories outside Latest.
function pooledGate(entries, scores) {
  const pool = entries
    .map(({ id }) => scores.get(id)?.score)
    .filter((score) => Number.isFinite(score))
    .toSorted((a, b) => a - b)
  if (pool.length < 10) {
    return () => null
  }
  const rank = Math.ceil((pool.length - 1) * 0.7) - 1
  return (score) => (score <= pool[rank] ? pool[rank + 1] : pool[rank])
}

// Sizes of Home's Latest section (docs/design/EDITORIAL_LIST_LAYOUT.md, "Home Latest"): each story is
// sized once and keeps its size while the session lives.
export default function createLatestSession() {
  const sealed = new Map()
  return (rows, entries, scores) => {
    let gate
    const isLead = (index) => sealed.get(rows[index]?.entry.id)?.type === "lead"
    for (let i = 0; i < rows.length;) {
      if (sealed.has(rows[i].entry.id)) {
        i++
        continue
      }
      gate ??= pooledGate(entries, scores)
      const start = i
      const block = []
      while (
        i < rows.length &&
        block.length < EDITORIAL_RULES.blockSize &&
        !sealed.has(rows[i].entry.id)
      ) {
        block.push(rows[i++].entry)
      }
      const records = new Map(
        block.map(({ id }) => {
          const record = scores.get(id)
          return [id, { ...record, gate: gate(record?.score) }]
        }),
      )
      const selected = new Map()
      selectBlock(block, records, EDITORIAL_RULES, "narrow", selected, isLead(start - 1), isLead(i))
      for (const entry of block) {
        sealed.set(entry.id, {
          type: selected.get(entry.id),
          image: getEditorialImageClass(entry),
          prominence: records.get(entry.id),
        })
      }
    }
    return sealed
  }
}

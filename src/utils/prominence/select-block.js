// The caller passes one unsealed run. Never pair across a day, block or page boundary.
export default function selectBlock(
  block,
  prominence,
  rules,
  width,
  selected,
  followsLead = false,
  precedesLead = false,
) {
  const eligible = block
    .filter(({ id, status }) => {
      const record = prominence?.get(id)
      return status === "unread" && Number.isFinite(record?.score) && !record.disqualified
    })
    .toSorted((a, b) => prominence.get(b.id).score - prominence.get(a.id).score)
  if (eligible.length === 0) {
    return
  }
  const best = eligible[0].id
  const { gate, score } = prominence.get(best)
  if (
    !(followsLead && best === block[0].id) &&
    !(precedesLead && best === block.at(-1).id) &&
    (gate == null || score >= gate)
  ) {
    selected.set(best, "lead")
    eligible.shift()
  }
  for (const { id } of eligible.slice(0, rules.mediumPerBlock)) {
    selected.set(id, "medium")
  }
  if (width !== "wide") {
    return
  }
  for (let i = 1; i < block.length; i++) {
    const a = block[i - 1].id,
      b = block[i].id
    if (selected.get(a) === "medium" && selected.get(b) === "medium") {
      selected.set(a, "pair-start")
      selected.set(b, "pair-end")
    }
  }
}

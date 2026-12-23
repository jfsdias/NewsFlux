/**
 * The phone's summary as blocks to show: its plain text marks a key point with "- " and nothing
 * else (docs/native-bridge.md, "Summaries by the phone"). Never HTML.
 */
const deviceSummaryBlocks = (text) => {
  const blocks = []
  for (const line of String(text ?? "").split("\n")) {
    const point = line.startsWith("- ")
    const content = (point ? line.slice(2) : line).trim()
    if (!content) {
      continue
    }
    const last = blocks.at(-1)
    if (!point) {
      blocks.push({ type: "paragraph", text: content })
    } else if (last?.type === "points") {
      last.items.push(content)
    } else {
      blocks.push({ type: "points", items: [content] })
    }
  }
  return blocks
}

export default deviceSummaryBlocks

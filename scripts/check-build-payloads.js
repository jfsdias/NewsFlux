import { measureBuildPayloads, verifyPayloadBudgets } from "#scripts/build-payloads.js"

// Five percent above the measured production build with Discover enabled.
const budgets = {
  home: { raw: 2_921_227, gzip: 863_670 },
  install: { raw: 4_527_724, gzip: 1_405_436 },
}

const sizes = measureBuildPayloads("build")
verifyPayloadBudgets(sizes, budgets)
for (const [payload, { files, raw, gzip }] of Object.entries(sizes)) {
  console.log(`${payload}: ${files.length} files, ${raw} bytes raw, ${gzip} bytes gzip`)
}

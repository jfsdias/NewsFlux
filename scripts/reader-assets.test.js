import assert from "node:assert/strict"
import { test } from "node:test"

import { findOptionalReaderAssets } from "#scripts/reader-assets.js"

const chunk = (fileName, flags = {}) => ({
  type: "chunk",
  fileName,
  imports: [],
  ...flags,
})

test("the reader asset catalogue follows the optional chunks by source and leaves shared assets installed", () => {
  const bundle = Object.fromEntries(
    [
      chunk("assets/shell.js", { isEntry: true, imports: ["assets/shared.js"] }),
      chunk("assets/shared.js"),
      chunk("assets/handbook.js", {
        isDynamicEntry: true,
        facadeModuleId: "/project/src/pages/Handbook.jsx",
        imports: ["assets/handbook-helpers.js"],
      }),
      chunk("assets/handbook-helpers.js"),
      chunk("assets/changed-player-name.js", {
        isDynamicEntry: true,
        facadeModuleId: "/project/src/components/ui/PlyrPlayer.jsx",
        imports: ["assets/shared.js", "assets/handbook-helpers.js", "assets/video-only.js"],
        viteMetadata: { importedCss: new Set(["assets/changed-player-name.css"]) },
      }),
      chunk("assets/video-only.js"),
      chunk("assets/renamed-hls.js", {
        isDynamicEntry: true,
        facadeModuleId: "/project/node_modules/hls.js/dist/hls.mjs",
      }),
    ].map((entry) => [entry.fileName, entry]),
  )
  const assets = findOptionalReaderAssets(bundle)
  assert.deepEqual(assets.player, [
    "assets/changed-player-name.css",
    "assets/changed-player-name.js",
    "assets/video-only.js",
  ])
  assert.deepEqual(assets.hls, ["assets/renamed-hls.js"])
  assert.deepEqual(assets.highlight, [])
})

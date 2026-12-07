import assert from "node:assert/strict"
import { test } from "node:test"

import { listenKeys } from "nanostores"

const { feedIconsState, resetFeedIcons, updateFeedIcon } = await import(
  new URL("feedIconsState.js", import.meta.url)
)

// useFeedIcons subscribes with `keys: [id]`. Home renders hundreds of source marks; when one icon
// loads, only the marks of that icon may re-render, or the burst ends in React #185.
test("an icon subscription is notified for its own icon only", () => {
  resetFeedIcons()
  const seen = []
  const unbind = listenKeys(feedIconsState, [7], (value) => seen.push(value[7]?.url ?? null))

  feedIconsState.setKey(8, { url: "data:other", width: null, height: null })
  feedIconsState.setKey(9, { url: "data:another", width: null, height: null })
  assert.deepEqual(seen, [])

  feedIconsState.setKey(7, { url: "data:mine", width: null, height: null })
  updateFeedIcon(7, { width: 256, height: 256 })
  assert.deepEqual(seen, ["data:mine", "data:mine"])
  assert.deepEqual(feedIconsState.get()[7], { url: "data:mine", width: 256, height: 256 })

  unbind()
  resetFeedIcons()
})

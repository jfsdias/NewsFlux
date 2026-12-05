/* eslint-disable react-refresh/only-export-components */

import Polyglot from "node-polyglot"
import React, { useState } from "react"
import { createRoot } from "react-dom/client"

import ArticleCard from "@/components/Article/ArticleCard"
import ArticleGridCard from "@/components/Article/ArticleGridCard"
import { polyglotState } from "@/hooks/useLanguage"
import englishPhrases from "@/locales/en-US.json"
import { getDefaultSettings, settingsState } from "@/store/settingsState"
import prepareEntry from "@/utils/entry-presentation"

globalThis.__prepareEntry = prepareEntry
settingsState.set({ ...getDefaultSettings(), showFeedIcon: false })
polyglotState.setKey("polyglot", new Polyglot({ phrases: englishPhrases, locale: "en-US" }))
const missing = "/scripts/tests/fixtures/missing-cover.jpg"
const valid = "/scripts/tests/fixtures/valid-hero.svg"
const buildEntry = (id, candidates) => ({
  id,
  title: "Test",
  published_at: "2026-01-01T00:00:00Z",
  coverSource: candidates[0]?.src,
  coverCandidates: candidates,
  coverWidth: 1200,
  coverHeight: 675,
})
const candidate = (src) => ({ src, width: 1200, height: 675 })
const entries = [
  buildEntry(1, [candidate(missing), candidate(valid)]),
  buildEntry(2, [candidate(missing)]),
  buildEntry(3, [candidate(valid)]),
  buildEntry(3, [candidate("/scripts/tests/fixtures/valid-horizontal.svg")]),
  prepareEntry({
    ...buildEntry(4, []),
    enclosures: [],
    content: `<picture><source type="image/unsupported-example" srcset="/scripts/tests/fixtures/broken-image.jpg 2000w"><source media="(min-width: 1000px)" type="image/svg+xml" srcset="/scripts/tests/fixtures/valid-horizontal.svg 2000w"><img src="/scripts/tests/fixtures/valid-hero.svg" width="800" height="450" alt="News photo"></picture>`,
  }),
  prepareEntry({
    ...buildEntry(5, []),
    enclosures: [],
    content: `<picture><source srcset="/scripts/tests/fixtures/broken-image.jpg 2000w"><img src="/scripts/tests/fixtures/broken-image.jpg" width="1800" height="1000"></picture><img src="/scripts/tests/fixtures/valid-hero.svg" width="600" height="400">`,
  }),
  prepareEntry({
    ...buildEntry(6, []),
    enclosures: [],
    content: `<picture><source media="(min-width: 1000px)" srcset="/scripts/tests/fixtures/broken-image.jpg 2000w"><img src="/scripts/tests/fixtures/valid-horizontal.svg" width="1800" height="1000"></picture><img src="/scripts/tests/fixtures/valid-hero.svg" width="600" height="400">`,
  }),
  prepareEntry({
    ...buildEntry(7, []),
    enclosures: [],
    content: `<picture><source media="(min-width: 1000px)" srcset="/scripts/tests/fixtures/valid-horizontal.svg 1200w"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAUEBA==" srcset="/scripts/tests/fixtures/valid-hero.svg 400w" width="800" height="450"></picture>`,
  }),
  prepareEntry({
    ...buildEntry(8, []),
    enclosures: [],
    content: `<img src="/scripts/tests/fixtures/valid-hero.svg" srcset="/scripts/tests/fixtures/valid-hero.svg 400w, /scripts/tests/fixtures/valid-horizontal.svg 1200w" sizes="100vw" width="800" height="450">`,
  }),
  prepareEntry({
    ...buildEntry(9, []),
    enclosures: [],
    content: `<picture><source type="image/unsupported-example" srcset="/scripts/tests/fixtures/broken-image.jpg 2400w"><source media="(min-width: 1000px)" srcset="/scripts/tests/fixtures/valid-horizontal.svg 2000w"><img width="1800" height="1000"></picture><img src="/scripts/tests/fixtures/valid-hero.svg" width="600" height="400">`,
  }),
  prepareEntry({
    ...buildEntry(10, []),
    enclosures: [],
    content: `<picture><source media="(prefers-color-scheme: dark)" srcset="/scripts/tests/fixtures/valid-horizontal.svg 2000w"><img width="1800" height="1000"></picture><img src="/scripts/tests/fixtures/valid-hero.svg" width="600" height="400">`,
  }),
]
function Harness() {
  const [index, setIndex] = useState(0)
  const [mountKey, setMountKey] = useState(0)
  const [grid, setGrid] = useState(false)
  return (
    <>
      <button onClick={() => setIndex(4)}>Responsive</button>
      <button onClick={() => setIndex(5)}>Failed picture</button>
      <button onClick={() => setIndex(6)}>Fail after resize</button>
      <button onClick={() => setIndex(7)}>Placeholder</button>
      <button onClick={() => setIndex(8)}>Standalone srcset</button>
      <button onClick={() => setIndex(9)}>Source only</button>
      <button onClick={() => setIndex(10)}>Theme media</button>
      <button onClick={() => setGrid(!grid)}>Toggle grid</button>
      <button onClick={() => setIndex(1)}>Exhaust</button>
      <button onClick={() => setIndex(2)}>New entry</button>
      <button onClick={() => setIndex(3)}>Changed candidates</button>
      <button
        onClick={() => {
          setIndex(0)
          setMountKey(mountKey + 1)
        }}
      >
        Remount
      </button>
      {grid ? (
        <ArticleGridCard
          key={mountKey}
          displayTitle="Test"
          entry={entries[index]}
          sourceName="Test feed"
        />
      ) : (
        <ArticleCard
          key={mountKey}
          displayTitle="Test"
          entry={entries[index]}
          sourceName="Test feed"
        />
      )}
    </>
  )
}
createRoot(document.querySelector("#root")).render(<Harness />)

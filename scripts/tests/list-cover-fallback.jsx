/* eslint-disable react-refresh/only-export-components */

import Polyglot from "node-polyglot"
import React, { useState } from "react"
import { createRoot } from "react-dom/client"

import ArticleCard from "@/components/Article/ArticleCard"
import { polyglotState } from "@/hooks/useLanguage"
import englishPhrases from "@/locales/en-US.json"
import { getDefaultSettings, settingsState } from "@/store/settingsState"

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
]
function Harness() {
  const [index, setIndex] = useState(0)
  const [mountKey, setMountKey] = useState(0)
  return (
    <>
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
      <ArticleCard
        key={mountKey}
        displayTitle="Test"
        entry={entries[index]}
        sourceName="Test feed"
      />
    </>
  )
}
createRoot(document.querySelector("#root")).render(<Harness />)

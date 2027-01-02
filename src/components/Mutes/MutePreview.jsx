import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import { getMutePreviewEntries } from "@/apis/entries"
import { polyglotState } from "@/hooks/useLanguage"
import { getEntriesMatchingTerm } from "@/utils/mutes"

const MAX_LISTED_TITLES = 3

/** @type {{ feedId?: number | null, entries: import("@/app-types").Entry[] | null, failed: boolean }} */
const NO_ANSWER = { entries: null, failed: false }

// The latest articles of `feedId` (of every source when null), asked for once a word is there and
// only again for another source. `entries` is null while there is no answer.
const usePreviewEntries = (feedId, wanted) => {
  const [answer, setAnswer] = useState(NO_ANSWER)
  const current = answer.feedId === feedId ? answer : NO_ANSWER
  const loaded = current.entries !== null

  useEffect(() => {
    if (!wanted || loaded) {
      return
    }
    let cancelled = false
    const load = async () => {
      let next
      try {
        const { entries } = await getMutePreviewEntries(feedId)
        next = { feedId, entries, failed: false }
      } catch {
        next = { feedId, entries: null, failed: true }
      }
      if (!cancelled) {
        setAnswer(next)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [feedId, loaded, wanted])

  return current
}

// What a word would hide among the latest articles, before it is muted. It never stands in the way:
// with no answer the word can be muted all the same.
/**
 * @param {{ feedId?: string | number | null, term: string }} props
 */
const MutePreview = ({ feedId = null, term }) => {
  const { polyglot } = useStore(polyglotState)
  const { entries, failed } = usePreviewEntries(feedId, term !== "")

  if (term === "") {
    return null
  }

  const matching = entries ? getEntriesMatchingTerm(entries, term) : []
  let status = polyglot.t("mutes.preview_loading")
  if (failed || entries?.length === 0) {
    status = polyglot.t("mutes.preview_unavailable")
  } else if (entries) {
    status = polyglot.t(matching.length > 0 ? "mutes.preview_hides" : "mutes.preview_none", {
      count: matching.length,
      total: entries.length,
    })
  }

  return (
    <div className="mute-preview">
      <p className="mute-preview__status" role="status">
        {status}
      </p>
      {matching.length > 0 && (
        <ul className="mute-dialog__titles">
          {matching.slice(0, MAX_LISTED_TITLES).map((entry) => (
            <li key={entry.id}>{entry.title}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default MutePreview

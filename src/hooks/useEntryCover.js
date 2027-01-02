import { useState } from "react"

import useSourceOnlyRevision from "@/hooks/useSourceOnlyRevision"
import EMPTY_PICTURE_SRC from "@/utils/responsive-cover-placeholder"

const getCoverCandidates = (entry) =>
  Array.isArray(entry.coverCardCandidates)
    ? entry.coverCardCandidates
    : entry.coverCandidates?.length
      ? entry.coverCandidates
      : entry.coverSource
        ? [{ src: entry.coverSource, width: entry.coverWidth, height: entry.coverHeight }]
        : []

/**
 * The list row or tile cover: the first candidate that has not failed, with the load and error
 * handlers that move on to the next one. `hasCandidates` stays true once an entry had a candidate,
 * so a virtualized row keeps its frame (and height) when every candidate fails.
 */
const useEntryCover = (entry) => {
  const candidates = getCoverCandidates(entry)
  const sourceOnlyRevision = useSourceOnlyRevision(candidates)
  const candidateKey = JSON.stringify([entry.id, candidates, sourceOnlyRevision])
  const [failureState, setFailureState] = useState(
    /** @type {{ candidateKey: string, failedSources: string[] }} */ ({
      candidateKey,
      failedSources: [],
    }),
  )
  const failedSources = failureState.candidateKey === candidateKey ? failureState.failedSources : []
  const cover = candidates.find(({ src }) => src && !failedSources.includes(src)) ?? null

  const onError = () => {
    if (!cover) {
      return
    }
    setFailureState((previous) => ({
      candidateKey,
      failedSources: [
        ...new Set([
          ...(previous.candidateKey === candidateKey ? previous.failedSources : []),
          cover.src,
        ]),
      ],
    }))
  }

  const onLoad = ({ currentTarget }) => {
    if (cover?.picture?.emptyFallback && currentTarget.currentSrc.startsWith(EMPTY_PICTURE_SRC)) {
      onError()
    }
  }

  return { candidates, cover, hasCandidates: candidates.some(({ src }) => src), onError, onLoad }
}

export default useEntryCover

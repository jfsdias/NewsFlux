import { useCallback, useState } from "react"

/**
 * Where the reader is in Catch up: the first page (null), the page holding a story (`{ id }`), or
 * past the last page. Anchoring on a story keeps the place when pages are cut again.
 *
 * Beside an open story (the open book) Catch up has one page, and it is the page of that story,
 * until the reader turns it; another story, or this one come back to, is followed again.
 * Closing it without having turned returns to the place it was opened from.
 *
 * @template Anchor
 * @param {{ isBesideStory: boolean, openId?: number }} params
 */
const useCatchUpPlace = ({ isBesideStory, openId }) => {
  const [anchor, setAnchor] = useState(/** @type {Anchor | null} */ (null))
  // The story that was open when the page was last turned beside it.
  const [turnedAtId, setTurnedAtId] = useState(/** @type {number | null} */ (null))
  if (turnedAtId !== null && turnedAtId !== openId) {
    setTurnedAtId(null)
  }

  const setPlace = useCallback(
    (/** @type {Anchor} */ next) => {
      setAnchor(next)
      setTurnedAtId(openId ?? null)
    },
    [openId],
  )

  return {
    anchor,
    followedId: isBesideStory && turnedAtId !== openId ? openId : undefined,
    setPlace,
  }
}

export default useCatchUpPlace

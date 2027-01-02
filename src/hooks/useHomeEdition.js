import { useCallback, useRef } from "react"

import { contentState } from "@/store/contentState"
import { isHomeEditionOld, isNewHomeEditionDue } from "@/utils/home-edition"

/** The list loads next to its sources and counts, which may take longer and are not waited for. */
const listLoadEnd = () =>
  new Promise((resolve) => {
    const unsubscribe = contentState.listen(({ isArticleListReady }) => {
      if (isArticleListReady) {
        unsubscribe()
        resolve(null)
      }
    })
  })

/**
 * When a loaded Home becomes a new edition (see `@/utils/home-edition`). `refresh` is the reader
 * asking for one. `mayBeDue` is for the start of a load: what a new edition also needs is then asked
 * for next to the list. `settle` is for its end, when the reader may have scrolled or opened a story
 * since: it answers whether the list makes a new edition, and when that one was made.
 *
 * What the reader asked for lives as long as the load of the list: it ends with it, answered or
 * failed, and says nothing about the next.
 *
 * @param {{
 *   cardsRef: import("react").RefObject<HTMLElement>,
 *   refreshArticleList: (() => Promise<unknown>) | undefined,
 * }} options
 */
const useHomeEdition = ({ cardsRef, refreshArticleList }) => {
  const askedRef = useRef(false)
  const builtAtRef = useRef(/** @type {number | null} */ (null))

  const refresh = useCallback(async () => {
    if (!refreshArticleList) {
      return
    }
    // A load already on its way (Home reloading by itself) is the answer too.
    askedRef.current = true
    if (contentState.get().isArticleListReady) {
      void refreshArticleList()
    }
    if (contentState.get().isArticleListReady) {
      // No load started.
      askedRef.current = false
      return
    }
    await listLoadEnd()
  }, [refreshArticleList])

  const restoreEdition = useCallback((builtAt) => {
    builtAtRef.current = builtAt
  }, [])

  const mayBeDue = useCallback(
    () => askedRef.current || isHomeEditionOld(builtAtRef.current, Date.now()),
    [],
  )

  const settle = useCallback(
    /** @param {{ hasLoaded: boolean, isFirst: boolean }} load */
    ({ hasLoaded, isFirst }) => {
      const { activeContent, articleListUpdatedAt, isHomeSnapshotOffline } = contentState.get()
      const isAsked = askedRef.current
      askedRef.current = false
      const isNew =
        hasLoaded &&
        (isFirst ||
          isNewHomeEditionDue({
            asked: isAsked,
            atTop: (cardsRef.current?.scrollTop ?? 0) <= 0,
            builtAt: builtAtRef.current,
            isOffline: isHomeSnapshotOffline,
            isReading: Boolean(activeContent),
            now: Date.now(),
          }))
      if (isNew) {
        // An edition made from the offline copy has no time to tell.
        builtAtRef.current = isHomeSnapshotOffline ? null : articleListUpdatedAt
        if (isAsked) {
          cardsRef.current?.scrollTo({ top: 0 })
        }
      }
      return { builtAt: builtAtRef.current, isNew }
    },
    [cardsRef],
  )

  return { mayBeDue, refresh, restoreEdition, settle }
}

export default useHomeEdition

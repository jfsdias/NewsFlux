import { useEffect } from "react"

import { contentState } from "@/store/contentState"
import { HOME_RESUME_COALESCE_MS, shouldRefreshHomeOnResume } from "@/utils/home-resume-refresh"

/**
 * Loads Home again when the reader comes back to it: focus, a visible tab, or the connection back
 * (see `shouldRefreshHomeOnResume`). Never under an open story.
 *
 * @param {((trigger?: { isResume: boolean }) => unknown) | undefined} refreshArticleList
 */
const useHomeResumeRefresh = (refreshArticleList) => {
  useEffect(() => {
    let wasBlurred = false
    let wasHidden = document.visibilityState === "hidden"
    let wasOffline = navigator.onLine === false
    /** @type {ReturnType<typeof setTimeout> | null} */
    let refreshTimer = null
    let refreshOnline = false
    let lastRefreshAt = Number.NEGATIVE_INFINITY
    // When the current Home list arrived: Home opening counts, so a return right after it (a tab
    // opened in the background, a password prompt) does not load everything a second time.
    let loaded = { revision: contentState.get().articleListSnapshotRevision, at: Date.now() }
    const unsubscribeLoaded = contentState.listen(({ articleListSnapshotRevision }) => {
      if (articleListSnapshotRevision !== loaded.revision) {
        loaded = { revision: articleListSnapshotRevision, at: Date.now() }
      }
    })

    const canRefreshHome = () => {
      const content = contentState.get()
      return content.infoFrom === "home" && !content.activeContent && content.isArticleListReady
    }
    const scheduleRefresh = ({ online = false } = {}) => {
      if (refreshTimer !== null) {
        globalThis.clearTimeout(refreshTimer)
      }
      refreshOnline ||= online
      refreshTimer = globalThis.setTimeout(() => {
        refreshTimer = null
        const now = Date.now()
        const fromOnline = refreshOnline
        refreshOnline = false
        if (
          !canRefreshHome() ||
          navigator.onLine === false ||
          !shouldRefreshHomeOnResume({
            now,
            lastRefreshAt,
            loadedAt: loaded.at,
            online: fromOnline,
          })
        ) {
          return
        }
        lastRefreshAt = now
        void refreshArticleList?.({ isResume: true })
      }, HOME_RESUME_COALESCE_MS)
    }
    const handleResume = () => {
      if (document.visibilityState === "hidden" || (!wasBlurred && !wasHidden)) {
        return
      }
      wasBlurred = false
      wasHidden = false
      scheduleRefresh()
    }
    const handleBlur = () => {
      wasBlurred = true
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        wasHidden = true
        return
      }
      handleResume()
    }
    const handleOffline = () => {
      wasOffline = true
    }
    const handleOnline = () => {
      if (!wasOffline) {
        return
      }
      wasOffline = false
      scheduleRefresh({ online: true })
    }

    globalThis.addEventListener("blur", handleBlur)
    globalThis.addEventListener("focus", handleResume)
    globalThis.addEventListener("offline", handleOffline)
    globalThis.addEventListener("online", handleOnline)
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      if (refreshTimer !== null) {
        globalThis.clearTimeout(refreshTimer)
      }
      unsubscribeLoaded()
      globalThis.removeEventListener("blur", handleBlur)
      globalThis.removeEventListener("focus", handleResume)
      globalThis.removeEventListener("offline", handleOffline)
      globalThis.removeEventListener("online", handleOnline)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [refreshArticleList])
}

export default useHomeResumeRefresh

import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useRef } from "react"

import { setEntriesStarred } from "@/apis"
import { polyglotState } from "@/hooks/useLanguage"
import useRefreshCounts from "@/hooks/useRefreshCounts"
import { setEntries } from "@/store/contentState"
import { settingsState } from "@/store/settingsState"
import { patchEntries } from "@/utils/fetched-content"
import {
  applyNotificationSaves,
  NOTIFICATION_SAVES_MESSAGE,
  rememberNotificationLanguage,
} from "@/utils/notification-saves"

/** Applies the stories saved from a notification: on opening, on return, and while open. */
const useNotificationSaves = () => {
  const { language } = useStore(settingsState, { keys: ["language"] })
  const { polyglot } = useStore(polyglotState)
  const refreshCounts = useRefreshCounts()
  const latestRef = useRef({ polyglot, refreshCounts })
  useEffect(() => {
    latestRef.current = { polyglot, refreshCounts }
  }, [polyglot, refreshCounts])

  useEffect(() => {
    void rememberNotificationLanguage(language).catch(() => {})
  }, [language])

  useEffect(() => {
    let running = false
    let again = false
    const apply = async () => {
      // A save tapped while another is on its way gets its own turn afterwards.
      if (running) {
        again = true
        return
      }
      if (document.visibilityState === "hidden") {
        return
      }
      running = true
      try {
        const saved = await applyNotificationSaves({ save: (ids) => setEntriesStarred(ids, true) })
        if (saved.length > 0) {
          setEntries((entries) =>
            patchEntries(entries, new Map(saved.map((id) => [id, { starred: true }]))),
          )
          Message.success(latestRef.current.polyglot.t("actions.notification_saved", saved.length))
          await latestRef.current.refreshCounts({ force: true })
        }
      } catch {
        // Kept in the cache: the next opening or return tries again.
      } finally {
        running = false
        if (again) {
          again = false
          void apply()
        }
      }
    }
    const handleMessage = (event) => {
      if (event.data?.type === NOTIFICATION_SAVES_MESSAGE) {
        void apply()
      }
    }
    void apply()
    const { serviceWorker } = globalThis.navigator
    document.addEventListener("visibilitychange", apply)
    serviceWorker?.addEventListener("message", handleMessage)
    return () => {
      document.removeEventListener("visibilitychange", apply)
      serviceWorker?.removeEventListener("message", handleMessage)
    }
  }, [])
}

export default useNotificationSaves

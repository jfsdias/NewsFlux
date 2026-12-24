import { useStore } from "@nanostores/react"
import { useEffect } from "react"

import { dataState, unreadTotalState } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import { isAppBadgeAvailable, showAppBadge } from "@/utils/app-badge"

/**
 * Mirrors the unread total on the installed app's icon while the setting is on. It only changes
 * while the app runs, which the setting says; signing out or turning it off clears the icon.
 */
const useAppBadge = () => {
  const { appIconBadge } = useStore(settingsState, { keys: ["appIconBadge"] })
  const { knownCounts } = useStore(dataState, { keys: ["knownCounts"] })
  const hasCounts = Boolean(knownCounts.unreadInfo)
  const unreadTotal = useStore(unreadTotalState)
  const active = appIconBadge && isAppBadgeAvailable()

  useEffect(() => {
    if (active && hasCounts) {
      void showAppBadge(unreadTotal)
    }
  }, [active, hasCounts, unreadTotal])

  // Also on start: the app may have been closed before the last sign-out cleared the icon.
  useEffect(() => {
    if (!active) {
      void showAppBadge(0)
      return
    }
    return () => void showAppBadge(0)
  }, [active])
}

export default useAppBadge

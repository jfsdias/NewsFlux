import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import AppDataContext from "@/contexts/app-data-context"
import createAppDataCoordinator from "@/data/app-data-coordinator"
import { authState } from "@/store/authState"
import { contentState, invalidateArticleList } from "@/store/contentState"
import { getAuthSessionKey } from "@/utils/auth"
import { startOfflineReading } from "@/utils/offline-reading"

const SessionAppDataProvider = ({ children }) => {
  const [coordinator] = useState(createAppDataCoordinator)

  useEffect(() => {
    const stopOfflineReading = startOfflineReading({
      ready: coordinator.bootstrap(),
      // Back online after showing saved articles: reload sources and counts, and the list unless
      // an article is open (the list then refreshes on the next visit or pull to refresh).
      onReconnected: () => {
        void coordinator.actions.refreshFeedData().catch(() => null)
        if (!contentState.get().activeContent) {
          invalidateArticleList()
        }
      },
    })
    return () => {
      stopOfflineReading()
      coordinator.dispose()
    }
  }, [coordinator])

  return <AppDataContext.Provider value={coordinator.actions}>{children}</AppDataContext.Provider>
}

const AppDataProvider = ({ children }) => {
  const auth = useStore(authState)
  const sessionKey = getAuthSessionKey(auth)

  return <SessionAppDataProvider key={sessionKey}>{children}</SessionAppDataProvider>
}

export default AppDataProvider

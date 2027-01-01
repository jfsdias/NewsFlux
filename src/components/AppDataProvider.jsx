import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import AppDataContext from "@/contexts/app-data-context"
import createAppDataCoordinator from "@/data/app-data-coordinator"
import { authState } from "@/store/authState"
import { startChoicesSync } from "@/store/choicesSyncState"
import { contentState, invalidateArticleList } from "@/store/contentState"
import { getAuthSessionKey } from "@/utils/auth"
import { startOfflineReading } from "@/utils/offline-reading"
import { startReadingCopies } from "@/utils/same-story/read-copies"

const SessionAppDataProvider = ({ children }) => {
  const [coordinator] = useState(createAppDataCoordinator)

  useEffect(() => startReadingCopies(), [])
  useEffect(() => startChoicesSync(), [])

  useEffect(() => {
    const stopOfflineReading = startOfflineReading({
      ready: coordinator.bootstrap(),
      // Back online after showing saved articles, or changes from an earlier visit were sent only
      // now: reload sources and counts, and the list unless an article is open (the list then
      // refreshes on the next visit or pull to refresh).
      onReconnected: async () => {
        if (!contentState.get().activeContent) {
          invalidateArticleList()
        }
        await coordinator.actions.refreshFeedData().catch(() => null)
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

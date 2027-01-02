import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import { fetchModelCatalog } from "@/apis/article-intelligence"
import { AdminLiteLLMError, readLiteLLMStatus } from "@/apis/article-intelligence-admin"
import useServerAiReady from "@/hooks/useServerAiReady"
import { isNative } from "@/platform/runtime"
import { authState } from "@/store/authState"
import { addableItemsState } from "@/store/nativeAppState"
import { correctionCountState } from "@/store/notNewsLearningState"
import phoneNotificationStatus from "@/store/phoneNotificationState"
import { settingsState } from "@/store/settingsState"
import { isAppBadgeAvailable } from "@/utils/app-badge"
import { getAuthSessionKey } from "@/utils/auth"
import { migrationActions } from "@/utils/litellm-migration-state"
import { isWebPushAvailable } from "@/utils/push-notifications"
import { searchSettingsCatalog } from "@/utils/settings-search"
import { storyCandidateRankingEndpoint } from "@/utils/story-candidate-api"

const useSettingsSearchContext = (query, polyglot, isBelowMedium, aiSummariesAvailable) => {
  const settings = useStore(settingsState)
  const addableItems = useStore(addableItemsState)
  const notNewsCorrectionCount = useStore(correctionCountState)
  const phoneStatus = useStore(phoneNotificationStatus)
  const sessionKey = getAuthSessionKey(useStore(authState))
  const serverAiReady = useServerAiReady()
  const [online, setOnline] = useState(() => navigator.onLine)
  /** @type {[Record<string, any> | null, Function]} */
  const [remote, setRemote] = useState(/** @type {Record<string, unknown> | null} */ (null))

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    globalThis.addEventListener("online", update)
    globalThis.addEventListener("offline", update)
    return () => {
      globalThis.removeEventListener("online", update)
      globalThis.removeEventListener("offline", update)
    }
  }, [])

  const context = {
    settings,
    addableItems,
    notNewsCorrectionCount,
    online,
    serverAiReady,
    storyCandidateRanking: storyCandidateRankingEndpoint() !== null,
    phoneNotifications: phoneStatus?.settings,
    native: isNative,
    appBadge: isAppBadgeAvailable(),
    webPush: isWebPushAvailable(),
    offlineSupported:
      (isNative || "serviceWorker" in navigator) &&
      Boolean(globalThis.indexedDB && globalThis.caches),
  }
  // The server-dependent controls stay out of results until the same read-only checks their
  // pages use succeed. Ordinary searches never read AI model or admin data.
  const candidates =
    serverAiReady && query
      ? searchSettingsCatalog({
          query,
          polyglot,
          isBelowMedium,
          aiSummariesAvailable,
          context: {
            ...context,
            aiModelCatalogue: true,
            liteLlmAdmin: true,
            liteLlmMigration: true,
          },
        })
      : []
  const needsModels = candidates.some(({ id }) => id === "ai-fallback")
  const needsAdmin = candidates.some(({ id }) => id.startsWith("litellm-"))

  useEffect(() => {
    if (!needsModels && !needsAdmin) {
      return
    }
    const controller = new AbortController()
    const options = { signal: controller.signal }
    const load = async () => {
      const [models, admin] = await Promise.allSettled([
        needsModels ? fetchModelCatalog(options) : null,
        needsAdmin ? readLiteLLMStatus(options) : null,
      ])
      if (controller.signal.aborted) {
        return
      }
      setRemote({
        sessionKey,
        needsModels,
        needsAdmin,
        aiModelCatalogue: models.status === "fulfilled" && Boolean(models.value),
        liteLlmAdmin:
          admin.status === "fulfilled"
            ? Boolean(admin.value)
            : admin.reason instanceof AdminLiteLLMError && admin.reason.status >= 500,
        liteLlmMigration:
          admin.status === "fulfilled" && migrationActions(admin.value, null, false).visible,
      })
    }
    void load()
    return () => controller.abort()
  }, [needsModels, needsAdmin, sessionKey])

  return {
    ...context,
    ...(remote?.sessionKey === sessionKey &&
    remote.needsModels === needsModels &&
    remote.needsAdmin === needsAdmin
      ? remote
      : null),
  }
}

export default useSettingsSearchContext

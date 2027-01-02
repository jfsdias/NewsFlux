import apiClient from "./ofetch"
import getWithOfflineSnapshot from "./offline-snapshot"

export * from "./categories"
export * from "./entries"
export * from "./feeds"
export * from "./saved-links"

export const exportOPML = async () => apiClient.get("/v1/export")

export const importOPML = (xmlContent) =>
  apiClient.raw("/v1/import", {
    method: "POST",
    body: xmlContent,
  })

export const getCurrentUser = (options) => getWithOfflineSnapshot("/v1/me", options)

export const getFeedIcon = async (id) => apiClient.get(`/v1/icons/${id}`)

export const getIntegrationsStatus = async () => getWithOfflineSnapshot("/v1/integrations/status")

export const saveEnclosureProgression = async (
  enclosureId,
  progress, // enclosureId: number, progress: number
) => apiClient.put(`/v1/enclosures/${enclosureId}`, { media_progression: progress })

import apiClient from "./ofetch"
import getWithOfflineSnapshot from "./offline-snapshot"

export const getFeeds = async () => getWithOfflineSnapshot("/v1/feeds")

export const getFeed = async (id) => apiClient.get(`/v1/feeds/${id}`)

export const getCounters = async () => getWithOfflineSnapshot("/v1/feeds/counters")

export const refreshFeed = async (id) => apiClient.raw(`/v1/feeds/${id}/refresh`, { method: "PUT" })

export const refreshAllFeed = async () => apiClient.raw("/v1/feeds/refresh", { method: "PUT" })

export const addFeed = async (url, categoryId, isFullText) =>
  apiClient.post("/v1/feeds", {
    feed_url: url,
    category_id: categoryId,
    crawler: isFullText,
  })

export const discoverFeeds = async (url) => {
  try {
    return await apiClient.post("/v1/discover", { url })
  } catch (error) {
    if (error?.status === 404) {
      return []
    }

    throw error
  }
}

export const deleteFeed = async (id) => {
  try {
    return await apiClient.raw(`/v1/feeds/${id}`, { method: "DELETE", retry: false })
  } catch (error) {
    // Miniflux returns 404 when the feed is already absent for this user.
    if (error?.status === 404) {
      return new Response(null, { status: 204 })
    }

    throw error
  }
}

export const updateFeed = async (id, newDetails) => {
  const { categoryId, title, siteUrl, feedUrl, hidden, disabled, isFullText } = newDetails

  const payload = {
    category_id: categoryId,
    title,
    site_url: siteUrl,
    feed_url: feedUrl,
    hide_globally: hidden,
    disabled,
    crawler: isFullText,
  }

  if (Object.hasOwn(newDetails, "blocklistRules")) {
    payload.blocklist_rules = newDetails.blocklistRules
  }
  if (Object.hasOwn(newDetails, "keeplistRules")) {
    payload.keeplist_rules = newDetails.keeplistRules
  }

  return apiClient.put(`/v1/feeds/${id}`, payload)
}

export const markFeedAsRead = async (id) => apiClient.put(`/v1/feeds/${id}/mark-all-as-read`)

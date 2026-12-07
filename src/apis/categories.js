import apiClient from "./ofetch"
import getWithOfflineSnapshot from "./offline-snapshot"

export const getCategories = async () => getWithOfflineSnapshot("/v1/categories")

export const refreshCategoryFeed = async (id) =>
  apiClient.raw(`/v1/categories/${id}/refresh`, { method: "PUT" })

export const addCategory = async (title) => apiClient.post("/v1/categories", { title })

export const deleteCategory = async (id) =>
  apiClient.raw(`/v1/categories/${id}`, { method: "DELETE" })

export const updateCategory = async (id, newTitle, hidden = false) =>
  apiClient.put(`/v1/categories/${id}`, {
    hide_globally: hidden,
    title: newTitle,
  })

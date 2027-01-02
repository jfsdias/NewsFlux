import { getCategories } from "./categories"
import { getEntry, getOriginalContent, setEntriesStarred } from "./entries"
import { getFeeds } from "./feeds"
import apiClient from "./ofetch"

import { authState } from "@/store/authState"
import { catalogCategoriesState, catalogFeedsState } from "@/store/dataState"
import createSaveSharedLink from "@/utils/save-shared-link"
import { SAVED_LINKS_FEED_URL } from "@/utils/saved-links"

/**
 * Creates the holder of saved links: the server reads its address once and, being disabled in the
 * same call, never polls it again — a paused source is never read, so it can never fail.
 */
export const createSavedLinksHolder = (categoryId) =>
  apiClient.post("/v1/feeds", {
    feed_url: SAVED_LINKS_FEED_URL,
    category_id: categoryId,
    disabled: true,
  })

/**
 * `POST /v1/feeds/{id}/entries/import`: 201 `{id}` when the address is new, 200 `{id}` when it is
 * already there, 400 when that story was removed before or the source does not exist.
 */
export const importSavedLink = async (feedId, payload) => {
  const response = await apiClient.raw(`/v1/feeds/${feedId}/entries/import`, {
    method: "POST",
    body: payload,
  })
  // ofetch has already parsed the body into `_data`; the status tells new (201) from already there (200).
  return { alreadyThere: response.status === 200, entryId: Number(response._data?.id) }
}

// One runner per server: the in-flight holder creation is shared by the saves of one account only.
let runnerServer = null
/** @type {ReturnType<typeof createSaveSharedLink> | null} */
let runner = null

const getRunner = () => {
  const server = authState.get()?.server ?? ""
  if (server !== runnerServer || runner === null) {
    runnerServer = server
    runner = createSaveSharedLink({
      feeds: () => catalogFeedsState.get(),
      categories: () => catalogCategoriesState.get(),
      createHolder: createSavedLinksHolder,
      importEntry: importSavedLink,
      fetchContent: (entryId) => getOriginalContent(entryId, { save: true }),
      getEntry: (entryId) => getEntry(entryId),
      starEntry: (entryId) => setEntriesStarred([entryId], true),
    })
  }
  return runner
}

/**
 * Saves a shared page into the holder: creates the holder when the catalog has none yet, imports
 * the story (starred, unread, with the title rules of `savedLinkTitle`), then brings its text.
 * Resolves to `{ outcome, entryId? }` with outcome "saved", "saved-without-text", "already-saved"
 * or "removed"; rejects only when the save itself could not be tried (no connection, refused).
 */
export const saveSharedLink = ({ url, title }) => getRunner()({ url, title })

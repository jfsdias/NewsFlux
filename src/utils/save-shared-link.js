// eslint-disable-next-line import/extensions -- Node's direct unit runner requires the extension.
import { isSavedLinksHolder, savedLinkTitle } from "./saved-links.js"

/**
 * The Save of a shared link, with its calls injected so the rules are testable on their own:
 * `feeds()` and `categories()` read the current catalog, `createHolder(categoryId)` creates the
 * paused holder in the first folder, `importEntry(feedId, payload)` answers 201 (new) or 200
 * (already there) and throws with `status` 400 when the server refuses the page, `fetchContent`
 * brings the text, `getEntry`/`starEntry` read and star an existing story.
 *
 * The holder is created before the import (an import into a source that does not exist is
 * refused), and two saves at the same moment share one in-flight creation, so they land in one
 * holder. The text is fetched only for a new story: an already saved one keeps what it has.
 */
const createSaveSharedLink = (deps) => {
  /** @type {Promise<{ feed_id?: number, id?: number }> | null} */
  let holderRequest = null

  const ensureHolder = async () => {
    const existing = deps.feeds().find(isSavedLinksHolder)
    if (existing) {
      return existing
    }
    if (!holderRequest) {
      const categoryId = deps.categories()[0]?.id
      holderRequest = Promise.resolve(deps.createHolder(categoryId)).catch((error) => {
        // A failed creation must not be remembered: the next save tries again.
        holderRequest = null
        throw error
      })
    }
    const created = await holderRequest
    return { id: created.feed_id ?? created.id }
  }

  return async ({ url, title }) => {
    const holder = await ensureHolder()
    let imported
    try {
      imported = await deps.importEntry(holder.id, {
        url,
        title: savedLinkTitle(title, url),
        status: "unread",
        starred: true,
      })
    } catch (error) {
      if (error?.status === 400) {
        // Removed before (tombstoned), or the holder is gone: the server does not take it again.
        return { outcome: "removed" }
      }
      throw error
    }
    const { entryId, alreadyThere } = imported
    if (alreadyThere) {
      const entry = await deps.getEntry(entryId).catch(() => null)
      if (entry && entry.starred === false) {
        await deps.starEntry(entryId)
      }
      return { outcome: "already-saved", entryId }
    }
    // Then the text. It may not come (the call fails, or the page has no readable text); the
    // story stays saved either way.
    try {
      const fetched = await deps.fetchContent(entryId)
      if (typeof fetched?.content !== "string" || fetched.content.trim() === "") {
        return { outcome: "saved-without-text", entryId }
      }
    } catch {
      return { outcome: "saved-without-text", entryId }
    }
    return { outcome: "saved", entryId }
  }
}

export default createSaveSharedLink

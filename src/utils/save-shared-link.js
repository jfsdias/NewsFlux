// eslint-disable-next-line import/extensions -- Node's direct unit runner requires the extension.
import { isSavedLinksHolder, savedLinkTitle } from "./saved-links.js"

/**
 * The Save of a shared link, with its calls injected so the rules are testable on their own:
 * `feeds()` and `categories()` read the catalog on the screen, `serverFeeds()` asks the server,
 * `createHolder(categoryId)` creates the paused holder in the first folder, `importEntry(feedId,
 * payload)` answers 201 (new) or 200 (already there) and throws with `status` 400 when the server
 * refuses the page, `fetchContent` brings the text, `getEntry`/`starEntry` read and star an existing
 * story.
 *
 * A share often opens the app cold, before the catalog arrives, and the holder may have been deleted
 * on another device. So only the server says that there is no holder: it is asked before creating
 * one, and again when it refuses a page. Saves at the same moment share that one question.
 */
const createSaveSharedLink = (deps) => {
  /** @type {Promise<number> | null} */
  let holderRequest = null

  const findOrCreateHolder = async () => {
    const feeds = await deps.serverFeeds()
    const existing = feeds.find((feed) => isSavedLinksHolder(feed))
    if (existing) {
      return existing.id
    }
    // Without a folder, the server takes the reader's first one.
    const created = await deps.createHolder(deps.categories()[0]?.id)
    return created.feed_id
  }

  const askHolder = async () => {
    holderRequest ??= findOrCreateHolder()
    try {
      return await holderRequest
    } finally {
      holderRequest = null
    }
  }

  // Resolves to null when the server does not take this page again.
  const importPage = async (payload) => {
    const known = deps.feeds().find((feed) => isSavedLinksHolder(feed))?.id
    const holderId = known ?? (await askHolder())
    try {
      return await deps.importEntry(holderId, payload)
    } catch (error) {
      if (error?.status !== 400) {
        throw error
      }
    }
    // Refused: the page was removed before, or the holder on the screen is gone from the server.
    const currentId = known === undefined ? holderId : await askHolder()
    if (currentId === holderId) {
      return null
    }
    return deps.importEntry(currentId, payload)
  }

  return async ({ url, title }) => {
    const imported = await importPage({
      url,
      title: savedLinkTitle(title, url),
      status: "unread",
      starred: true,
    })
    if (!imported) {
      return { outcome: "removed" }
    }
    const { entryId, alreadyThere } = imported
    if (alreadyThere) {
      const entry = await deps.getEntry(entryId)
      if (entry.starred === false) {
        await deps.starEntry(entryId)
      }
      return { outcome: "already-saved", entryId }
    }
    // Then the text, only for a new story. It may not come (the call fails, or the page has no
    // readable text); the story stays saved either way.
    try {
      const fetched = await deps.fetchContent(entryId)
      if (typeof fetched?.content === "string" && fetched.content.trim() !== "") {
        return { outcome: "saved", entryId }
      }
    } catch {
      // Saved without its text, below.
    }
    return { outcome: "saved-without-text", entryId }
  }
}

export default createSaveSharedLink

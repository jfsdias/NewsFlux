// eslint-disable-next-line import/extensions
import { createInvalidResponseError, isUnansweredFetch } from "./safe-request-error.js"

const recoverable = (error) =>
  (!error.status && (error.networkUnavailable || isUnansweredFetch(error))) ||
  (error.category === "invalid-response" && (!error.status || error.status === 200))

export const isolateEntryList = async (fetchWindow, offset, limit, offline = () => false) => {
  let original
  try {
    return await fetchWindow(offset, limit)
  } catch (error) {
    if (!recoverable(error) || offline() || !Number.isSafeInteger(limit) || limit <= 1) {
      throw error
    }
    original = error
  }

  // Count windows, independently of transport retries. Allow two paths down the tree.
  let remaining = Math.max(16, 4 * Math.ceil(Math.log2(limit)))
  let total
  const probe = async (start, size) => {
    if (offline() || remaining === 0) {
      throw original
    }
    remaining -= 1
    try {
      const result = await fetchWindow(start, size)
      total ??= result.total
      return result
    } catch (error) {
      if (!recoverable(error)) {
        throw error
      }
      return null
    }
  }
  const split = async (start, size) => {
    if (size === 1) {
      return { entries: [], paginationEntries: [], skippedCount: 1 }
    }
    const half = Math.floor(size / 2)
    const left = await probe(start, half)
    const right = await probe(start + half, size - half)
    if (!left && !right && size === limit) {
      throw original
    }
    const a = left ?? (await split(start, half))
    const b = right ?? (await split(start + half, size - half))
    return {
      entries: [...a.entries, ...b.entries],
      paginationEntries: [
        ...(a.paginationEntries ?? a.entries),
        ...(b.paginationEntries ?? b.entries),
      ],
      skippedCount: (a.skippedCount ?? 0) + (b.skippedCount ?? 0),
    }
  }
  const result = await split(offset, limit)
  if (result.entries.length === 0) {
    throw original
  }
  return { ...result, total, consumedCount: result.entries.length + result.skippedCount }
}

export const requireUsablePage = (page) => {
  if (page.entries.length === 0 && page.skippedCount) {
    throw createInvalidResponseError("article-list")
  }
  return page
}

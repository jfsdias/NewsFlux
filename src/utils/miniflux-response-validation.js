const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

const isPositiveInteger = (value) => Number.isSafeInteger(value) && value > 0

const assertTextOrNull = (record, field, label) => {
  if (
    !Object.hasOwn(record, field) ||
    (record[field] !== null && typeof record[field] !== "string")
  ) {
    throw new TypeError(`Invalid ${label} response`)
  }
}

const validateFeed = (feed) => {
  if (!isRecord(feed) || !isPositiveInteger(feed.id)) {
    throw new TypeError("Invalid feed response")
  }

  if (
    feed.category !== undefined &&
    feed.category !== null &&
    (!isRecord(feed.category) ||
      !isPositiveInteger(feed.category.id) ||
      (feed.category.title !== null && typeof feed.category.title !== "string"))
  ) {
    throw new TypeError("Invalid category response")
  }
}

export const validateMinifluxEntry = (entry, expectedId) => {
  if (!isRecord(entry) || !isPositiveInteger(entry.id)) {
    throw new TypeError("Invalid entry response")
  }
  if (entry.status !== "read" && entry.status !== "unread") {
    throw new TypeError("Invalid entry response")
  }
  if (typeof entry.starred !== "boolean") {
    throw new TypeError("Invalid entry response")
  }
  if (
    expectedId !== undefined &&
    (!isPositiveInteger(Number(expectedId)) || entry.id !== Number(expectedId))
  ) {
    throw new TypeError("Mismatched entry response")
  }

  assertTextOrNull(entry, "title", "entry")
  assertTextOrNull(entry, "content", "entry")
  validateFeed(entry.feed)

  return entry
}

export const validateMinifluxEntryList = (response) => {
  if (
    !isRecord(response) ||
    !Number.isSafeInteger(response.total) ||
    response.total < 0 ||
    !Array.isArray(response.entries)
  ) {
    throw new TypeError("Invalid entries response")
  }

  const entries = []
  const paginationEntries = []
  for (const entry of response.entries) {
    try {
      entries.push(validateMinifluxEntry(entry))
      paginationEntries.push(entry)
    } catch {
      if (isRecord(entry) && isPositiveInteger(entry.id)) {
        const boundary = { id: entry.id }
        for (const key of ["published_at", "changed_at"]) {
          if (typeof entry[key] === "string" && Number.isFinite(Date.parse(entry[key]))) {
            boundary[key] = entry[key]
          }
        }
        if (boundary.published_at || boundary.changed_at) {
          paginationEntries.push(boundary)
        }
      }
    }
  }
  const consumedCount = response.entries.length
  return {
    ...response,
    entries,
    consumedCount,
    skippedCount: consumedCount - entries.length,
    paginationEntries,
  }
}

export default validateMinifluxEntryList

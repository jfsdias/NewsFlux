/** The sources opened last on this phone, for the menu of the app's icon. Pure. */
const OPENED = /^\/feed\/([1-9]\d{0,15})(?:\/|$)/u
const REMEMBERED = 8
const OFFERED = 3

/** The source whose list, or a story opened from it, is at this address; null elsewhere. */
export const openedSource = (pathname) => {
  const id = Number(OPENED.exec(pathname)?.[1])
  return Number.isSafeInteger(id) ? id : null
}

export const withOpened = (ids, id) =>
  [id, ...ids.filter((other) => other !== id)].slice(0, REMEMBERED)

/** Only sources the reader still has and shows, as they are published to the phone. */
export const quickSources = (ids, sources) => {
  const byId = new Map(sources.map((source) => [source.id, source]))
  return ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .slice(0, OFFERED)
}

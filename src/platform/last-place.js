/**
 * The story that was open when the app was put away. Phones close apps in the background to free
 * memory; opening NewsFlux again soon after goes on with that story instead of starting at Home.
 * The position inside it is kept by the reader itself (docs/READING_CONTINUITY_STORAGE.md). Pure.
 */
const KEPT_MS = 60 * 60 * 1000
const STORY =
  /^((?:\/(?:all|today|catch-up|starred|history|(?:feed|category)\/[1-9]\d{0,15}))?)\/entry\/[1-9]\d{0,15}$/u

/**
 * Goes on with that story over its list, unless something outside (a widget, a link, a notification)
 * says where to go, before or meanwhile.
 *
 * @param {{ list: string, route: string } | null} place
 * @param {{ navigate: Function, overruled: () => boolean }} reader
 */
export const resumePlace = async (place, { navigate, overruled }) => {
  if (!place || overruled()) {
    return
  }
  await navigate(place.list, { replace: true })
  if (!overruled()) {
    await navigate(place.route)
  }
}

/** What to keep for the page open now, or "" when it is not a story. */
export const describePlace = (pathname, now) =>
  STORY.test(pathname) ? JSON.stringify({ route: pathname, at: now }) : ""

/** `{ list, route }` to open again, or null when there is nothing recent to go on with. */
export const placeToResume = (stored, now) => {
  try {
    const { at, route } = JSON.parse(stored)
    const match = STORY.exec(route)
    // Home's own stories have no list before "/entry".
    return match && at <= now && now - at < KEPT_MS ? { list: match[1] || "/", route } : null
  } catch {
    return null
  }
}

// The holder of saved links: the one source whose address is this repository's own Atom feed, so
// every page saved from any app lands in it. It is created paused (disabled) on the first save, so
// the server reads the address once and never polls it again: it can never fail or go stale.
export const SAVED_LINKS_FEED_URL =
  "https://raw.githubusercontent.com/jfsdias/NewsFlux/main/public/saved-links.xml"

// The share's title travels as plain text, cut to 300 characters, never as HTML: it is rendered
// escaped like every other story title.
export const MAX_SHARED_TITLE_LENGTH = 300

export const isSavedLinksHolder = (feed) => feed?.feed_url === SAVED_LINKS_FEED_URL

// Control characters and runs of whitespace become one space, so a share cannot smuggle layout.
export const sharedTitleText = (title) => {
  let text = ""
  for (const character of String(title ?? "")) {
    const code = character.codePointAt(0) ?? 0
    text += code < 0x20 || code === 0x7f ? " " : character
  }
  return text.replaceAll(/\s+/g, " ").trim().slice(0, MAX_SHARED_TITLE_LENGTH)
}

/**
 * The title the saved story gets: the share's title when it gave one, otherwise the address's host
 * and path, without the scheme and without the query.
 */
export const savedLinkTitle = (sharedTitle, url) => {
  const title = sharedTitleText(sharedTitle)
  if (title) {
    return title
  }
  const address = new URL(url)
  return `${address.host}${address.pathname === "/" ? "" : address.pathname}`
}

/** The host of a shared address, for the sheet; "" when it does not parse. */
export const sharedLinkHost = (url) => {
  try {
    return new URL(url).host
  } catch {
    return ""
  }
}

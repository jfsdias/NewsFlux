// A tap on the tab one is already on (phone bar, rail and sidebar).

/** Said to the page on screen; a page with a list of stories takes it (`useTabTop`). */
export const TAB_TOP_EVENT = "newsflux:tab-top"

/**
 * On the destination's own page a list of stories goes to its top, and there is nowhere to go:
 * true. With a story open, or on a page below the destination, the address is another one.
 */
export const tapOwnTab = (pathname, destination) =>
  pathname === destination &&
  !globalThis.dispatchEvent(new Event(TAB_TOP_EVENT, { cancelable: true }))

/** For a destination that is a link. A click that opens it elsewhere stays the browser's. */
export const keepOwnTab = (event, pathname, destination) => {
  const opensElsewhere = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
  if (!opensElsewhere && tapOwnTab(pathname, destination)) {
    event.preventDefault()
  }
}

/** The same for every link inside a container (the sidebar). */
export const keepOwnTabLink = (event) => {
  const link = event.target.closest("a")
  if (link?.origin === globalThis.location.origin) {
    keepOwnTab(event, globalThis.location.pathname, link.pathname)
  }
}

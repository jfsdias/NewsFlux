// Opening a story from a phone's list: the card's photo grows into the reader's hero
// (View Transitions). Browsers without the API, reduced motion, a card without a visible photo and
// wide windows, where the photo would cross the page or the crease, open as before.
const TRANSITION_NAME = "story-photo"
const CARD_PHOTO = ":is(.grid-card-media, .row-card-thumb, .tile-card-media, .card-thumbnail) img"
// The page holds still until the reader's first frame exists; past this, it opens without it.
const HERO_WAIT_MS = 120
const HERO_POLL_MS = 8

const findCardPhoto = (entryId) => {
  if (
    typeof document.startViewTransition !== "function" ||
    !document.querySelector('.app[data-window-class="COMPACT"]') ||
    globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return null
  }
  // CARD_PHOTO selects the card's <img>, so the chain answers HTMLImageElement.
  const photo = /** @type {HTMLImageElement | null} */ (
    document
      .querySelector(`a.article-entry[data-entry-id="${CSS.escape(String(entryId))}"]`)
      ?.closest(".article-entry-card-shell")
      ?.querySelector(CARD_PHOTO)
  )
  if (!photo?.complete || photo.naturalWidth === 0) {
    return null
  }
  const box = photo.getBoundingClientRect()
  return box.width > 0 && box.bottom > 0 && box.top < globalThis.innerHeight ? photo : null
}

const waitForHero = () =>
  new Promise((resolve) => {
    const deadline = performance.now() + HERO_WAIT_MS
    const check = () => {
      const hero = document.querySelector(".imm-hero__image")
      if (hero || performance.now() > deadline) {
        resolve(hero)
      } else {
        globalThis.setTimeout(check, HERO_POLL_MS)
      }
    }
    check()
  })

/** Calls `openEntry(navigateOptions)`, inside the transition when it applies. */
const openWithStoryTransition = (entryId, openEntry) => {
  const photo = findCardPhoto(entryId)
  if (!photo) {
    openEntry()
    return
  }
  const root = document.documentElement
  photo.style.viewTransitionName = TRANSITION_NAME
  const transition = document.startViewTransition(async () => {
    photo.style.viewTransitionName = ""
    root.dataset.storyOpening = ""
    openEntry({ flushSync: true })
    const hero = await waitForHero()
    // The photo arrives by growing; its own fade-in would blink once the transition ends.
    hero?.style.setProperty("animation", "none")
  })
  const finish = () => {
    delete root.dataset.storyOpening
  }
  // A transition the browser skips (page hidden, another one started) still opens the story.
  transition.ready.catch(() => {})
  transition.finished.finally(finish).catch(() => {})
}

export default openWithStoryTransition

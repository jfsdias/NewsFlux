// "Save" on a notification (Android; ADR 0003). The service worker has no account key, so a tap
// only leaves the story's id in this cache; the signed-in app saves it, at once when a window is
// open, otherwise the next time it opens. The names are repeated in public/push-sw.js.
export const NOTIFICATION_SAVES_CACHE = "newsflux-notification-saves"
export const NOTIFICATION_SAVES_MESSAGE = "newsflux-notification-saves"
const LANGUAGE_PATH = "/__notification-saves/language"
const ENTRY_PATH = /^\/__notification-saves\/entry\/(\d+)$/

const getCaches = (env) => env.caches ?? null

/** Remembers the interface language, so the notification's button is not in the device's. */
export const rememberNotificationLanguage = async (language, env = globalThis) => {
  const cache = await getCaches(env)?.open(NOTIFICATION_SAVES_CACHE)
  await cache?.put(LANGUAGE_PATH, new Response(language))
}

/**
 * Saves every story left by the worker and forgets the ones the app accepted. A failed save stays
 * for the next time.
 *
 * @param {{ save: (entryIds: number[]) => Promise<unknown>, env?: typeof globalThis }} params
 * @returns {Promise<number[]>} the saved entry ids
 */
export const applyNotificationSaves = async ({ save, env = globalThis }) => {
  const caches = getCaches(env)
  if (!caches || !(await caches.has(NOTIFICATION_SAVES_CACHE))) {
    return []
  }
  const cache = await caches.open(NOTIFICATION_SAVES_CACHE)
  const pending = []
  for (const request of await cache.keys()) {
    const id = Number(ENTRY_PATH.exec(new URL(request.url).pathname)?.[1])
    if (id > 0) {
      pending.push({ id, request })
    }
  }
  if (pending.length === 0) {
    return []
  }
  const ids = pending.map(({ id }) => id)
  await save(ids)
  await Promise.all(pending.map(({ request }) => cache.delete(request)))
  return ids
}

/** An explicit sign-out: a save tapped for one account must not reach another. */
export const clearNotificationSaves = async (env = globalThis) => {
  await getCaches(env)
    ?.delete(NOTIFICATION_SAVES_CACHE)
    .catch(() => {})
}

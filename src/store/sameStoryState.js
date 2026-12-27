import { atom } from "nanostores"

import { authState } from "@/store/authState"
import { dataState, getDataSessionRevision } from "@/store/dataState"
import { getSameStory, SAME_STORY_MAX_IDS, sameStoryEndpoint } from "@/utils/same-story/api"

const SAME_STORY_FRESH_TTL_MS = 600_000
const SAME_STORY_RETRY_TTL_MS = 60_000
const MAX_SAME_STORY_CACHE_IDS = 2000
// The server has no index for this account, and waiting brings none.
const NO_INDEX_REASONS = new Set(["INDEX_OFF", "OTHER_ACCOUNT"])

// By story, what `getSameStory` answers.
export const sameStoryState = atom(new Map())

const areOthersEqual = (a, b) =>
  a.length === b.length && a.every((other, index) => otherEqual(other, b[index]))

const otherEqual = (a, b) =>
  a === b ||
  (a.id === b.id &&
    a.feed_id === b.feed_id &&
    a.published_at === b.published_at &&
    a.title === b.title &&
    a.score === b.score &&
    a.cosine === b.cosine &&
    a.near === b.near &&
    areOthersEqual(a.rivals ?? [], b.rivals ?? []))

const recordEqual = (a, b) => {
  if (a === b) {
    return true
  }
  if (!a || !b || a.title !== b.title || a.near !== b.near) {
    return false
  }
  return areOthersEqual(a.others, b.others)
}

const mapsEqual = (a, b) => {
  if (a === b) {
    return true
  }
  if (a.size !== b.size) {
    return false
  }
  for (const [id, record] of a) {
    if (b.get(id) !== record) {
      return false
    }
  }
  return true
}

const positiveIdsOf = (rawIds) => {
  const unique = []
  const seen = new Set()
  for (const raw of rawIds ?? []) {
    const id = Number(raw)
    if (Number.isSafeInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id)
      unique.push(id)
    }
  }
  return unique
}

const authValue = (auth) => (typeof auth === "function" ? auth() : auth)
const canAsk = (opts) => {
  if (opts.endpoint() === null || !opts.isOnline()) {
    return false
  }
  const credentials = authValue(opts.auth)
  return Boolean(credentials?.token && credentials?.server)
}

const createSameStoryStore = (targetAtom) => {
  // Ordered by most recent update; oldest key sits at the front for eviction at 2,000 ids.
  const cache = new Map()
  // The stories on screen: a list longer than the limit keeps them all.
  let shownIds = new Set()
  // After a failure, `answersOf` asks nothing more until then.
  let quietUntil = 0
  const queuedIds = new Set()
  let inFlight = /** @type {{ promise: Promise<unknown> } | null} */ (null)
  let sessionRevision = getDataSessionRevision()

  const defaults = {
    getSameStory,
    endpoint: sameStoryEndpoint,
    auth: () => authState.get(),
    isOnline: () => globalThis.navigator?.onLine !== false,
    getSessionRevision: getDataSessionRevision,
    now: () => Date.now(),
    batchLimit: SAME_STORY_MAX_IDS,
  }

  const syncSession = (getSessionRevision = defaults.getSessionRevision) => {
    const current = getSessionRevision()
    if (current === sessionRevision) {
      return false
    }
    sessionRevision = current
    inFlight = null
    cache.clear()
    shownIds.clear()
    queuedIds.clear()
    quietUntil = 0
    if (targetAtom.get().size > 0) {
      targetAtom.set(new Map())
    }
    return true
  }

  const isFresh = (id, time) => {
    const hit = cache.get(id)
    return Boolean(hit) && time - hit.at < hit.ttlMs
  }

  const writeCacheEntry = (id, entry) => {
    if (cache.has(id)) {
      cache.delete(id)
    }
    cache.set(id, entry)
  }

  const evictOldest = () => {
    for (const id of cache.keys()) {
      if (cache.size <= MAX_SAME_STORY_CACHE_IDS) {
        break
      }
      if (!shownIds.has(id)) {
        cache.delete(id)
      }
    }
  }

  const publishFromCache = () => {
    evictOldest()
    const prev = targetAtom.get()
    const next = new Map()
    for (const [id, hit] of cache) {
      if (hit.record) {
        next.set(id, hit.record)
      }
    }
    if (!mapsEqual(prev, next)) {
      targetAtom.set(next)
    }
  }

  const takeQueuedBatch = (time, batchLimit) => {
    const batch = []
    for (const id of queuedIds) {
      queuedIds.delete(id)
      if (!isFresh(id, time)) {
        batch.push(id)
        if (batch.length >= batchLimit) {
          break
        }
      }
    }
    return batch
  }

  const start = (batch, opts) => {
    const requestRevision = sessionRevision
    const promise = (async () => {
      /** @type {Awaited<ReturnType<typeof getSameStory>> | null} */
      let response = null
      let failed = false
      try {
        response = await opts.getSameStory(batch, { auth: authValue(opts.auth) })
      } catch {
        failed = true
      }

      if (opts.getSessionRevision() !== requestRevision || sessionRevision !== requestRevision) {
        syncSession(opts.getSessionRevision)
        return null
      }

      const settledAt = opts.now()
      if (!failed && response?.available === true) {
        const pendingSet = new Set(response.pending)
        for (const id of batch) {
          const prevRecord = cache.get(id)?.record ?? null
          if (pendingSet.has(id)) {
            writeCacheEntry(id, {
              at: settledAt,
              ttlMs: SAME_STORY_RETRY_TTL_MS,
              record: prevRecord,
            })
          } else {
            const incoming = response.stories?.get(id) ?? null
            const record = recordEqual(prevRecord, incoming) ? prevRecord : incoming
            writeCacheEntry(id, {
              at: settledAt,
              ttlMs: SAME_STORY_FRESH_TTL_MS,
              record,
            })
          }
        }
      } else {
        for (const id of batch) {
          const prevRecord = cache.get(id)?.record ?? null
          writeCacheEntry(id, {
            at: settledAt,
            ttlMs: SAME_STORY_RETRY_TTL_MS,
            record: prevRecord,
          })
        }
      }
      publishFromCache()
      return response
    })().finally(() => {
      if (inFlight?.promise === promise) {
        inFlight = null
      }
      syncSession(opts.getSessionRevision)
      if (!inFlight && queuedIds.size > 0 && canAsk(opts)) {
        const nextBatch = takeQueuedBatch(opts.now(), opts.batchLimit)
        if (nextBatch.length > 0) {
          void start(nextBatch, opts)
        }
      }
    })
    inFlight = { promise }
    return promise
  }

  const request = (rawIds, overrides) => {
    const opts = overrides ? { ...defaults, ...overrides } : defaults
    syncSession(opts.getSessionRevision)
    if (!canAsk(opts)) {
      return Promise.resolve(null)
    }
    const time = opts.now()
    const ids = positiveIdsOf(rawIds)
    shownIds = new Set(ids)
    const needed = ids.filter((id) => !isFresh(id, time))
    if (needed.length === 0) {
      return Promise.resolve(null)
    }
    if (inFlight) {
      for (const id of needed) {
        queuedIds.add(id)
      }
      return inFlight.promise
    }
    const batch = needed.slice(0, opts.batchLimit)
    for (const id of needed.slice(opts.batchLimit)) {
      queuedIds.add(id)
    }
    return start(batch, opts)
  }

  /**
   * What the index knows of any stories, on screen or not. What the list already asked is not asked again.
   * `unasked` are the ones nobody could answer for yet: none where there is no index to wait for.
   */
  const answersOf = async (rawIds, overrides) => {
    const opts = overrides ? { ...defaults, ...overrides } : defaults
    syncSession(opts.getSessionRevision)
    const requestRevision = sessionRevision
    const answers = new Map()
    const pending = []
    let unasked = []
    for (const id of positiveIdsOf(rawIds)) {
      const hit = cache.get(id)
      if (hit?.record) {
        answers.set(id, hit.record)
      } else if (hit?.ttlMs !== SAME_STORY_FRESH_TTL_MS || !isFresh(id, opts.now())) {
        unasked.push(id)
      }
    }
    if (opts.endpoint() === null) {
      return { answers, unasked: [] }
    }
    while (unasked.length > 0 && canAsk(opts) && opts.now() >= quietUntil) {
      const response = await opts
        .getSameStory(unasked.slice(0, opts.batchLimit), { auth: authValue(opts.auth) })
        .catch(() => null)
      if (opts.getSessionRevision() !== requestRevision) {
        return { answers: new Map(), unasked: [] }
      }
      if (response?.available !== true) {
        quietUntil = opts.now() + SAME_STORY_RETRY_TTL_MS
        if (NO_INDEX_REASONS.has(response?.reasonCode)) {
          return { answers, unasked: [] }
        }
        break
      }
      for (const [id, record] of response.stories) {
        answers.set(id, record)
      }
      pending.push(...response.pending)
      unasked = unasked.slice(opts.batchLimit)
    }
    return { answers, unasked: [...unasked, ...pending] }
  }

  return { answersOf, request, syncSession }
}

const defaultStore = createSameStoryStore(sameStoryState)

dataState.subscribe(() => {
  defaultStore.syncSession()
})

/**
 * @param {number[]} ids
 * @param {{
 *   getSameStory?: typeof getSameStory,
 *   endpoint?: typeof sameStoryEndpoint,
 *   auth?: () => { token?: string, server?: string } | null,
 *   isOnline?: () => boolean,
 *   getSessionRevision?: typeof getDataSessionRevision,
 *   now?: () => number,
 *   batchLimit?: number,
 * }} [options]
 */
export const requestSameStory = (ids, options) => defaultStore.request(ids, options)

/** @param {number[]} ids @param {Parameters<typeof requestSameStory>[1]} [options] */
export const sameStoryAnswersOf = (ids, options) => defaultStore.answersOf(ids, options)

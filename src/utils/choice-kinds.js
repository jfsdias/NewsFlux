// What passes between the reader's devices, kind by kind (ADR 0006): what each one shows, how the
// server's copy of it is read, and what stays when two devices changed the same thing. Pure: the
// stores are handed in by `store/choicesSyncState.js`; the exchange itself is `choices-sync.js`.
/* eslint-disable import/extensions -- Native Node ESM tests import sibling helpers directly. */
import { fingerprint } from "./choices-record.js"
import { MAX_NOTE_LENGTH, sanitizeHighlights } from "./highlights.js"
import { withHomePreference } from "./home-preferences.js"
import { getActiveMutes, MAX_MUTES, MUTE_KINDS, sanitizeMutes } from "./mutes.js"
import { mergePlaces, sanitizePlaces } from "./shared-places.js"
import { sanitizeSmartView } from "./smart-views.js"
import { sanitizeSourceTints } from "./source-tint.js"
/* eslint-enable import/extensions */

/**
 * @typedef {import("./choices-record.js").ChoiceKind} ChoiceKind
 * @typedef {{ get: () => any, set: (value: any) => boolean, isLost: () => boolean }} ChoiceStore
 * @typedef {ChoiceStore & { getAgreed: () => any, setAgreed: (value: any) => void }} PlaceStore
 */

const VALID_ID = /^[1-9]\d{0,15}$/u
const isId = (key) => VALID_ID.test(key)

/** @param {{ feedId?: number, kind: string, term?: string }} mute */
const getMuteKey = ({ feedId, kind, term }) =>
  kind === MUTE_KINDS.WORD
    ? `${kind}:${term}`
    : kind === MUTE_KINDS.SOURCE
      ? `${kind}:${feedId}`
      : `${kind}:${feedId}:${term}`

/** @param {{ scope?: string, [field: string]: any }} mute */
const withoutScope = ({ scope: _scope, ...mute }) => mute

// Two devices that muted the same thing have one mute between them, so the key is what it hides.
// The scope names the account on one device; here it is the account of the exchange.
/** @returns {ChoiceKind} */
const createMuteKind = ({ getScope, mutes, now }) => {
  const isOurs = (mute) => mute.kind === MUTE_KINDS.WORD || mute.scope === getScope()
  return {
    kind: "mute",
    isLost: mutes.isLost,
    read: () =>
      new Map(
        getActiveMutes(mutes.get(), now())
          .filter((mute) => isOurs(mute))
          .map((mute) => [getMuteKey(mute), withoutScope(mute)]),
      ),
    clean: (value, key) => {
      const [mute] = sanitizeMutes([{ ...value, scope: getScope() }])
      return mute && getMuteKey(mute) === key ? withoutScope(mute) : undefined
    },
    write: (upserts, removed) => {
      const isReplaced = (mute) =>
        isOurs(mute) && (removed.has(getMuteKey(mute)) || upserts.has(getMuteKey(mute)))
      const incoming = [...upserts.values()].map((mute) =>
        mute.kind === MUTE_KINDS.WORD ? mute : { ...mute, scope: getScope() },
      )
      const active = getActiveMutes(mutes.get(), now())
      const next = [...active.filter((mute) => !isReplaced(mute)), ...incoming]
      return next.length <= MAX_MUTES && mutes.set(next)
    },
    dateOf: ({ createdAt }) => createdAt,
    expiresAt: ({ expiresAt }) => expiresAt,
  }
}

const getDefinition = (view) => fingerprint({ ...view, id: "" })

/** @returns {ChoiceKind} */
const createViewKind = ({ views }) => ({
  kind: "view",
  isLost: views.isLost,
  read: () => new Map(views.get().map((view) => [view.id, view])),
  clean: (value, key) => sanitizeSmartView({ ...value, id: key }) ?? undefined,
  write: (upserts, removed) => {
    const kept = views.get().filter(({ id }) => !removed.has(id))
    const known = new Set(kept.map(({ id }) => id))
    return views.set([
      ...kept.map((view) => upserts.get(view.id) ?? view),
      ...[...upserts.values()].filter(({ id }) => !known.has(id)),
    ])
  },
  // The same view saved by hand on two devices has an id on each.
  twinOf: (local, theirs) =>
    [...local].find(([, view]) => getDefinition(view) === getDefinition(theirs))?.[0],
})

const ORDER_KEY = "all"

/**
 * The order of a list, apart from what is in it: two devices that each added something must not
 * lose one of them for it. Comes after the list's own kind, so that what it names is here.
 *
 * @returns {ChoiceKind}
 */
const createOrderKind = ({ getKey, isKey, kind, store }) => ({
  kind,
  isLost: store.isLost,
  read: () => {
    const keys = store.get().map((item) => getKey(item))
    return new Map(keys.length > 0 ? [[ORDER_KEY, keys]] : [])
  },
  clean: (value, key) =>
    key === ORDER_KEY && Array.isArray(value) && value.every((item) => isKey(item))
      ? value
      : undefined,
  write: (upserts) => {
    const order = upserts.get(ORDER_KEY)
    if (!order) {
      return true
    }
    const placeOf = (item) => {
      const place = order.indexOf(getKey(item))
      return place === -1 ? order.length : place
    }
    return store.set(store.get().toSorted((a, b) => placeOf(a) - placeOf(b)))
  },
  isBeyond: (shown, theirs) => shown.some((key) => !theirs.includes(key)),
})

/** @returns {ChoiceKind} */
const createPinKind = ({ pins }) => ({
  kind: "pin",
  isLost: pins.isLost,
  read: () => new Map(pins.get().map((feedId) => [String(feedId), true])),
  clean: (value, key) => (value === true && isId(key) ? true : undefined),
  write: (upserts, removed) => {
    const kept = pins.get().filter((feedId) => !removed.has(String(feedId)))
    const added = [...upserts.keys()].map(Number).filter((feedId) => !kept.includes(feedId))
    return pins.set([...kept, ...added])
  },
})

/** @returns {ChoiceKind} */
const createTintKind = ({ tints }) => ({
  kind: "tint",
  isLost: tints.isLost,
  read: () => new Map(Object.entries(tints.get())),
  clean: (value, key) => (isId(key) ? sanitizeSourceTints({ [key]: value }, {})[key] : undefined),
  write: (upserts, removed) => {
    const kept = Object.entries(tints.get()).filter(([feedId]) => !removed.has(feedId))
    return tints.set(Object.fromEntries([...kept, ...upserts]))
  },
})

const HOME_KINDS = Object.freeze({ source: "sources", category: "categories" })
const parseHomeKey = (key) => {
  const [name, id, ...rest] = key.split(":")
  return Object.hasOwn(HOME_KINDS, name) && VALID_ID.test(id) && rest.length === 0
    ? { id, kind: HOME_KINDS[name] }
    : null
}

/** @returns {ChoiceKind} */
const createHomeKind = ({ home }) => ({
  kind: "home",
  isLost: home.isLost,
  read: () =>
    new Map(
      Object.entries(HOME_KINDS).flatMap(([name, kind]) =>
        Object.entries(home.get()[kind]).map(([id, wanted]) => [`${name}:${id}`, wanted]),
      ),
    ),
  clean: (value, key) => (parseHomeKey(key) && (value === 1 || value === -1) ? value : undefined),
  write: (upserts, removed) => {
    let preferences = home.get()
    for (const [key, value] of [...[...removed].map((gone) => [gone, 0]), ...upserts]) {
      const choice = parseHomeKey(key)
      if (choice) {
        preferences = withHomePreference(preferences, choice.kind, choice.id, value)
      }
    }
    return home.set(preferences)
  },
})

// A note is the one thing here nobody can write again, so none is dropped: of two different ones
// both stay, the older above, unless there is no room for the two.
const joinNotes = (older, newer) => {
  if (!older.note || newer.note.includes(older.note)) {
    return newer.note
  }
  if (!newer.note || older.note.includes(newer.note)) {
    return older.note
  }
  const both = `${older.note}\n\n${newer.note}`
  return both.length <= MAX_NOTE_LENGTH ? both : newer.note
}

const mergeHighlight = ({ isJoining, mine, mineAt, theirs, theirsAt }) => {
  if (mine && theirs) {
    const [older, newer] = mine.updatedAt > theirs.updatedAt ? [theirs, mine] : [mine, theirs]
    return { ...newer, note: joinNotes(older, newer) }
  }
  // Deleted on one side and edited on the other. On joining nobody edited it since: the later stays.
  if (isJoining) {
    return theirsAt > mineAt ? theirs : mine
  }
  return mine ?? theirs
}

const withoutAccount = ({ account: _account, ...highlight }) => highlight

/** @returns {ChoiceKind} */
const createHighlightKind = ({ getHighlightAccount, highlights }) => {
  const isOurs = ({ account }) => account === getHighlightAccount()
  return {
    kind: "highlight",
    isLost: highlights.isLost,
    read: () => {
      const all = highlights.get()
      return (
        all &&
        new Map(all.filter((item) => isOurs(item)).map((item) => [item.id, withoutAccount(item)]))
      )
    },
    clean: (value, key) => {
      const [highlight] = sanitizeHighlights([
        { ...value, id: key, account: getHighlightAccount() },
      ])
      return highlight && withoutAccount(highlight)
    },
    write: (upserts, removed) => {
      const isReplaced = (item) => isOurs(item) && (removed.has(item.id) || upserts.has(item.id))
      const incoming = [...upserts.values()].map((item) => ({
        ...item,
        account: getHighlightAccount(),
      }))
      return highlights.set([...highlights.get().filter((item) => !isReplaced(item)), ...incoming])
    },
    dateOf: ({ updatedAt }) => updatedAt,
    merge: mergeHighlight,
  }
}

const PLACES_KEY = "recent"

// Where the reader stopped in their last stories, as one item: the server remembers a deleted item
// for more than a year, and an item for each story would fill the account.
/** @returns {ChoiceKind} */
const createPlaceKind = ({ places }) => ({
  kind: "place",
  isLost: places.isLost,
  read: () => {
    const list = places.get()
    return new Map(list.length > 0 ? [[PLACES_KEY, list]] : [])
  },
  clean: (value, key) => {
    const list = key === PLACES_KEY ? sanitizePlaces(value) : []
    return list.length > 0 ? list : undefined
  },
  write: (upserts, removed) => places.set(removed.has(PLACES_KEY) ? [] : upserts.get(PLACES_KEY)),
  // On joining nothing is taken away.
  merge: ({ isJoining, mine = [], theirs = [] }) => {
    const merged = mergePlaces(isJoining ? [] : places.getAgreed(), mine, theirs)
    return merged.length > 0 ? merged : undefined
  },
  heard: (theirs = []) => places.setAgreed(theirs),
  dateOf: ([newest]) => newest.at,
})

/**
 * @param {{
 *   getHighlightAccount: () => string | null, getScope: () => string, now: () => number,
 *   highlights: ChoiceStore, home: ChoiceStore, mutes: ChoiceStore, pins: ChoiceStore,
 *   places: PlaceStore, tints: ChoiceStore, views: ChoiceStore,
 * }} stores
 * @returns {ChoiceKind[]}
 */
export const createChoiceKinds = (stores) => [
  createMuteKind(stores),
  createViewKind(stores),
  createOrderKind({
    kind: "view-order",
    store: stores.views,
    getKey: ({ id }) => id,
    isKey: (id) => typeof id === "string",
  }),
  createPinKind(stores),
  createOrderKind({
    kind: "pin-order",
    store: stores.pins,
    getKey: (feedId) => feedId,
    isKey: (feedId) => Number.isSafeInteger(feedId),
  }),
  createTintKind(stores),
  createHomeKind(stores),
  createHighlightKind(stores),
  createPlaceKind(stores),
]

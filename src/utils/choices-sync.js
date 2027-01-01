// How this device and the server agree about the reader's choices (ADR 0006). Pure: it knows neither
// the storage, nor the network, nor the clock; they are handed in, so every rule can be tested.
//
// Each kind of choice is described by:
//   kind      its name on the server
//   read()    what the device shows now: a Map from key to value; null when a later version of the
//             app wrote it and this one may not touch it
//   isLost()  the record is missing or unreadable, so what is not there was not deleted by the reader
//   clean(value, key)  the server's value as this version keeps it; undefined when it does not know it
//   write(upserts, removed)  false when the device could not keep them
// and, when the kind needs it:
//   merge({ mine, theirs, mineAt, theirsAt, isJoining })  the value to keep; undefined is deleted
//   dateOf(value)     when it was chosen, for a choice made before this device was part of it
//   expiresAt(value)  when it goes away by itself
//   isBeyond(shown, theirs)  what this device shows after taking the server's value holds something
//                     the server's lacks, and is sent in its turn
//   twinOf(local, theirs)  the key of the same thing made here under another name

/**
 * @typedef {string | number | boolean | object} ChoiceValue
 * @typedef {{
 *   kind: string,
 *   read: () => Map<string, any> | null,
 *   isLost: () => boolean,
 *   clean: (value: any, key: string) => any,
 *   write: (upserts: Map<string, any>, removed: Set<string>) => boolean,
 *   merge?: (sides: { mine: any, theirs: any, mineAt: number, theirsAt: number, isJoining: boolean }) => any,
 *   dateOf?: (value: any) => number,
 *   expiresAt?: (value: any) => number | null,
 *   isBeyond?: (shown: any, theirs: any) => boolean,
 *   twinOf?: (local: Map<string, any>, theirs: any) => string | undefined,
 * }} ChoiceKind
 * @typedef {[rev: number, print: string, expiresAt?: number]} SeenRow
 * @typedef {[at: number, print: string]} Edit when the reader left the item as the print says
 * @typedef {{
 *   version: 1, account: string, epoch: string | null, cursor: number, joined: boolean,
 *   seen: Record<string, SeenRow>, edits: Record<string, Edit>, sent: Record<string, string[]>,
 *   refused: Record<string, string>, isShort: boolean,
 * }} ChoicesRecord
 * @typedef {{ kind: string, key: string, rev: number, at: number, value: any }} ServerItem
 */

const RECORD_VERSION = 1
const MAX_CHANGES = 200
const MAX_REQUEST_BYTES = 256 * 1024
// Above what a full account needs; only a server that contradicts itself gets there.
const MAX_ROUNDS = 80

const idOf = (kind, key) => `${kind}|${key}`
const keyOfId = (kind, id) => id.slice(kind.length + 1)
const isOfKind = (kind, id) => id.startsWith(`${kind}|`)
const isCount = (value) => Number.isSafeInteger(value) && value >= 0
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

/** Nothing there, on either side. */
const NOTHING = ""

// cyrb53 (public domain): 53 bits, synchronous. It only has to tell one value of an item from
// another value of the same item.

export const fingerprint = (value) => {
  if (value === undefined) {
    return NOTHING
  }
  const text = JSON.stringify(value)
  let high = 0xde_ad_be_ef
  let low = 0x41_c6_ce_57
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index) // eslint-disable-line unicorn/prefer-code-point
    high = Math.imul(high ^ code, 2_654_435_761)
    low = Math.imul(low ^ code, 1_597_334_677)
  }
  high =
    Math.imul(high ^ (high >>> 16), 2_246_822_507) ^ Math.imul(low ^ (low >>> 13), 3_266_489_909)
  low =
    Math.imul(low ^ (low >>> 16), 2_246_822_507) ^ Math.imul(high ^ (high >>> 13), 3_266_489_909)
  return (4_294_967_296 * (2_097_151 & low) + (high >>> 0)).toString(36)
}

/** @returns {ChoicesRecord} */
export const createChoicesRecord = (account) => ({
  version: RECORD_VERSION,
  account,
  epoch: null,
  cursor: 0,
  joined: false,
  seen: {},
  edits: {},
  sent: {},
  refused: {},
  isShort: false,
})

const keepEntries = (value, isValid) =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).filter(([, item]) => isValid(item)),
  )

const isPrint = (value) => typeof value === "string"
const isSeenRow = (row) =>
  Array.isArray(row) && isCount(row[0]) && isPrint(row[1]) && (row.length === 2 || isCount(row[2]))
const isEdit = (edit) =>
  Array.isArray(edit) && edit.length === 2 && isCount(edit[0]) && isPrint(edit[1])

/**
 * The stored record, or null when it is nobody's or another account's: then sharing is off here.
 *
 * @returns {ChoicesRecord | null}
 */
export const sanitizeChoicesRecord = (value, account) => {
  if (
    !isRecord(value) ||
    value.version !== RECORD_VERSION ||
    !account ||
    value.account !== account
  ) {
    return null
  }
  const isWhole =
    isCount(value.cursor) &&
    isRecord(value.seen) &&
    Object.values(value.seen).every((row) => isSeenRow(row)) &&
    (value.epoch === null || typeof value.epoch === "string")
  if (!isWhole) {
    return createChoicesRecord(account) // what was agreed is unknown: join again
  }
  return {
    version: RECORD_VERSION,
    account,
    epoch: value.epoch,
    cursor: value.cursor,
    joined: value.joined === true,
    seen: value.seen,
    edits: keepEntries(value.edits, isEdit),
    sent: keepEntries(
      value.sent,
      (prints) => Array.isArray(prints) && prints.every((print) => isPrint(print)),
    ),
    refused: keepEntries(value.refused, isPrint),
    isShort: value.isShort === true,
  }
}

/**
 * For the first exchange after the app opens: what the server or the device had no room for is
 * tried once more.
 *
 * @param {ChoicesRecord} record
 * @returns {ChoicesRecord}
 */
export const retryLeftovers = (record) => ({
  ...record,
  refused: {},
  isShort: false,
  cursor: record.isShort ? 0 : record.cursor,
})

/**
 * What this device shows that is not what it last agreed on.
 *
 * @param {ChoicesRecord} record
 * @param {ChoiceKind[]} kinds
 * @param {number} now
 */
const findDifferences = (record, kinds, now) => {
  const differences = []
  for (const kind of kinds) {
    const local = kind.read() ?? new Map()
    for (const [key, value] of local) {
      const id = idOf(kind.kind, key)
      const row = record.seen[id]
      const print = fingerprint(value)
      if (print !== (row?.[1] ?? NOTHING)) {
        const date = kind.dateOf?.(value) ?? 0
        differences.push({
          id,
          kind: kind.kind,
          key,
          value,
          print,
          base: row?.[0] ?? 0,
          date,
          hasRunOut: false,
        })
      }
    }
    for (const [id, row] of Object.entries(record.seen)) {
      const key = keyOfId(kind.kind, id)
      if (isOfKind(kind.kind, id) && row[1] !== NOTHING && !local.has(key)) {
        const hasRunOut = row[2] !== undefined && row[2] <= now
        differences.push({
          id,
          kind: kind.kind,
          key,
          value: null,
          print: NOTHING,
          base: row[0],
          date: 0,
          hasRunOut,
        })
      }
    }
  }
  return differences
}

/**
 * Notes when each change was made. Called as the choices change, so that one made without a
 * connection keeps its own time: that of the last change, when the reader changed it twice.
 *
 * @param {ChoicesRecord} record
 * @param {ChoiceKind[]} kinds
 * @param {number} now
 * @returns {ChoicesRecord}
 */
export const noteEdits = (record, kinds, now) => {
  /** @type {Record<string, Edit>} */
  const edits = record.joined ? {} : { ...record.edits }
  for (const { hasRunOut, id, print } of findDifferences(record, kinds, now)) {
    const noted = record.edits[id]
    if (!record.joined && !noted) {
      continue // the choices of before have no time of their own yet
    }
    if (hasRunOut) {
      edits[id] = [0, NOTHING] // a mute that ran out is not a wish: it gives way to anything
    } else {
      edits[id] = noted?.[1] === print ? noted : [now, print]
    }
  }
  const isSame =
    Object.keys(edits).length === Object.keys(record.edits).length &&
    Object.entries(edits).every(
      ([id, [at, print]]) => record.edits[id]?.[0] === at && record.edits[id][1] === print,
    )
  return isSame ? record : { ...record, edits }
}

/**
 * A kind whose storage vanished is asked for again, never taken for a deletion.
 *
 * @param {ChoicesRecord} record
 * @param {ChoiceKind[]} kinds
 * @returns {ChoicesRecord}
 */
const askAgainForLost = (record, kinds) => {
  const lost = kinds.filter(
    (kind) =>
      kind.isLost() &&
      Object.entries(record.seen).some(
        ([id, row]) => isOfKind(kind.kind, id) && row[1] !== NOTHING,
      ),
  )
  if (lost.length === 0) {
    return record
  }
  const isKept = (id) => !lost.some(({ kind }) => isOfKind(kind, id))
  return {
    ...record,
    cursor: 0,
    seen: Object.fromEntries(Object.entries(record.seen).filter(([id]) => isKept(id))),
    edits: Object.fromEntries(Object.entries(record.edits).filter(([id]) => isKept(id))),
  }
}

const sizeOf = (value) => new TextEncoder().encode(JSON.stringify(value)).length

const collectChanges = (record, kinds, now) => {
  const changes = []
  let bytes = 0
  for (const { base, id, key, kind, print, value } of findDifferences(record, kinds, now)) {
    if (record.refused[id] === print) {
      continue
    }
    const change = { kind, key, base, at: record.edits[id]?.[0] ?? now, value }
    bytes += sizeOf(change)
    if (changes.length === MAX_CHANGES || (changes.length > 0 && bytes > MAX_REQUEST_BYTES)) {
      break
    }
    changes.push({ change, id, print })
  }
  return changes
}

const isServerItem = (item) =>
  isRecord(item) &&
  typeof item.kind === "string" &&
  typeof item.key === "string" &&
  isCount(item.rev) &&
  isCount(item.at) &&
  item.value !== undefined

const checkAnswer = (answer, since) => {
  const isValid =
    isRecord(answer) &&
    typeof answer.epoch === "string" &&
    isCount(answer.cursor) &&
    answer.cursor >= since &&
    Array.isArray(answer.items) &&
    Array.isArray(answer.conflicts) &&
    Array.isArray(answer.refused) &&
    [...answer.items, ...answer.conflicts].every((item) => isServerItem(item)) &&
    !(answer.more && answer.cursor === since)
  if (!isValid) {
    throw new TypeError("The server's answer about the choices could not be read")
  }
}

/**
 * The newest state of each item in an answer, oldest first.
 *
 * @param {{ conflicts: ServerItem[], items: ServerItem[] }} answer
 */
const getNewestItems = ({ conflicts, items }) => {
  /** @type {Map<string, ServerItem>} */
  const newest = new Map()
  for (const item of [...items, ...conflicts]) {
    const id = idOf(item.kind, item.key)
    if ((newest.get(id)?.rev ?? -1) < item.rev) {
      newest.set(id, item)
    }
  }
  return [...newest.values()].toSorted((a, b) => a.rev - b.rev)
}

const keepLater = ({ mine, mineAt, theirs, theirsAt }) => (mineAt > theirsAt ? mine : theirs)

/**
 * One kind of an answer, put in place. Nothing waits in here, so nobody changes the choices between
 * the reading and the writing.
 *
 * @param {ChoicesRecord} record changed in place: it is the copy `takeAnswer` made
 * @param {ChoiceKind} kind
 * @param {ServerItem[]} items
 * @param {number} now
 */
const takeKind = (record, kind, items, now) => {
  const local = kind.read() ?? new Map()
  const upserts = new Map()
  const removed = new Set()
  /** @type {{ id: string, item: ServerItem, minePrint: string, theirs?: any, editedAt?: number, print?: string }[]} */
  const written = []
  const agree = (id, item, print, value) => {
    const expiresAt = value === undefined ? null : (kind.expiresAt?.(value) ?? null)
    record.seen[id] = expiresAt === null ? [item.rev, print] : [item.rev, print, expiresAt]
  }
  const put = (key, value) => (value === undefined ? removed.add(key) : upserts.set(key, value))

  for (const item of items) {
    const { key } = item
    const id = idOf(kind.kind, key)
    const row = record.seen[id]
    // Without a `rev` the server never had it, or forgot that it was deleted.
    if (row && row[0] >= item.rev && item.rev > 0) {
      continue
    }
    const theirs = item.value === null ? undefined : kind.clean(item.value, key)
    const mine = local.get(key)
    const minePrint = fingerprint(mine)
    if (item.value !== null && theirs === undefined) {
      // Made by a later version of the app: it stays on the server, unless the reader changed the
      // item here after it. Their earlier change stays here alone.
      if (minePrint !== (row?.[1] ?? NOTHING)) {
        if ((record.edits[id]?.[0] ?? 0) > item.at) {
          record.seen[id] = [item.rev, fingerprint(item.value)]
        } else {
          record.refused[id] = minePrint
        }
      }
      continue
    }
    const theirPrint = fingerprint(theirs)
    if (minePrint === theirPrint) {
      if (theirs === undefined) {
        delete record.seen[id] // gone on both sides
      } else {
        agree(id, item, theirPrint, theirs)
      }
      delete record.edits[id]
      continue
    }
    if (record.sent[id]?.includes(theirPrint)) {
      agree(id, item, theirPrint, theirs) // this device's own, which changed here again since
      continue
    }
    const isChangedHere = minePrint !== (row?.[1] ?? NOTHING)
    const mineAt = record.edits[id]?.[0] ?? (mine === undefined ? 0 : (kind.dateOf?.(mine) ?? 0))
    const sides = { mine, theirs, mineAt, theirsAt: item.at, isJoining: row === undefined }
    const kept = isChangedHere ? (kind.merge ?? keepLater)(sides) : theirs
    const keptPrint = fingerprint(kept)
    if (keptPrint === theirPrint) {
      put(key, theirs)
      const twin =
        mine === undefined && theirs !== undefined ? kind.twinOf?.(local, theirs) : undefined
      if (twin !== undefined && !record.seen[idOf(kind.kind, twin)]) {
        removed.add(twin)
      }
      written.push({ id, item, minePrint, theirs })
    } else if (keptPrint === minePrint) {
      agree(id, item, theirPrint, theirs)
      record.edits[id] = [mineAt, minePrint]
    } else {
      put(key, kept)
      written.push({
        id,
        item,
        minePrint,
        editedAt: Math.max(mineAt, item.at),
        print: theirPrint,
      })
    }
  }

  if (upserts.size === 0 && removed.size === 0) {
    return
  }
  if (!kind.write(upserts, removed)) {
    // As if it had not been heard of: what is here stays, is not sent over it, and it is asked for
    // again the next time the app opens.
    record.isShort = true
    for (const { id, minePrint } of written) {
      record.refused[id] = minePrint
    }
    return
  }
  const after = kind.read() ?? new Map()
  for (const { editedAt, id, item, print: toCorrect, theirs } of written) {
    const shown = after.get(item.key)
    // What is shown, not what was received: a version that keeps less must not "correct" the others.
    const isBeyond =
      shown !== undefined && theirs !== undefined && Boolean(kind.isBeyond?.(shown, theirs))
    const print = toCorrect ?? (isBeyond ? fingerprint(theirs) : undefined)
    if (shown === undefined && item.value === null && print === undefined) {
      delete record.seen[id]
    } else {
      agree(id, item, print ?? fingerprint(shown), shown)
    }
    // What the app put together has the time of the later of the two, not of now: a choice the reader
    // made since on another device still comes after it.
    const at = editedAt ?? (isBeyond ? item.at : undefined)
    if (at === undefined) {
      delete record.edits[id]
    } else {
      record.edits[id] = [at, fingerprint(shown)]
    }
  }
}

/**
 * @param {ChoicesRecord} record
 * @param {{ epoch: string, cursor: number, more: boolean, items: ServerItem[], conflicts: ServerItem[], refused: { kind: string, key: string }[] }} answer
 * @param {ChoiceKind[]} kinds
 * @param {number} now
 * @returns {ChoicesRecord}
 */
const takeAnswer = (record, answer, kinds, now) => {
  const noted = noteEdits(record, kinds, now) // changed while the server answered
  const next = {
    ...noted,
    epoch: answer.epoch,
    cursor: answer.cursor,
    seen: { ...noted.seen },
    edits: { ...noted.edits },
    refused: { ...noted.refused },
  }
  const items = getNewestItems(answer)
  for (const kind of kinds) {
    const own = items.filter((item) => item.kind === kind.kind)
    takeKind(next, kind, own, now)
  }
  for (const { key, kind } of answer.refused) {
    const id = idOf(kind, key)
    next.refused[id] = record.sent[id]?.at(-1) ?? NOTHING
  }
  if (!answer.more) {
    next.sent = {} // whatever arrived has been seen by now
  }
  const isJoined = !next.joined && !answer.more
  next.joined ||= isJoined
  for (const { date, id, print } of findDifferences(next, kinds, now)) {
    const at = next.edits[id]?.[0] ?? (isJoined ? date : undefined)
    if (at !== undefined) {
      next.edits[id] = [at, print] // what the answer itself changed here is no new choice
    }
  }
  return next
}

/** The reader's choices, in the same state here and on the server, or the reason why not. */
export class ChoicesRefusal extends Error {
  /** @param {"erased" | "resync"} reason */
  constructor(reason) {
    super(`The server refused: ${reason}`)
    this.reason = reason
  }
}

/**
 * Exchanges with the server until both say the same. `load` gives the record as stored now, or null
 * when sharing was turned off or the account changed meanwhile; `save` stores it. What fails on the
 * way is thrown, and the next call goes on from there.
 *
 * @param {{
 *   kinds: ChoiceKind[],
 *   load: () => ChoicesRecord | null,
 *   save: (record: ChoicesRecord) => void,
 *   send: (request: object) => Promise<any>,
 *   now: () => number,
 * }} dependencies
 * @returns {Promise<"done" | "stopped" | "erased" | "unreadable">}
 */
export const syncChoices = async ({ kinds, load, now, save, send }) => {
  let hasRejoined = false
  let isFirst = true
  let isPageLeft = false
  let lastChanges = ""
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const stored = load()
    if (!stored) {
      return "stopped"
    }
    if (kinds.some((kind) => kind.read() === null)) {
      return "unreadable"
    }
    const asked = askAgainForLost(stored, kinds)
    const record = noteEdits(asked, kinds, now())
    // Nothing is sent before everything was heard: on joining, and while an answer has more pages,
    // what the next page says about an item may be this very change.
    const isListening = !record.joined || isPageLeft || asked !== stored
    const changes = isListening ? [] : collectChanges(record, kinds, now())
    if (!isFirst && !isListening && changes.length === 0) {
      return "done"
    }
    isFirst = false
    const request = JSON.stringify(changes.map(({ change }) => change))
    if (changes.length > 0 && request === lastChanges) {
      break // the same changes again: this server will never take them
    }
    lastChanges = request
    if (record !== stored || changes.length > 0) {
      // Noted before it leaves: the answer may be lost, and the choice may change before the next try.
      const sent = { ...record.sent }
      for (const { id, print } of changes) {
        sent[id] = [...(sent[id] ?? []).filter((known) => known !== print), print]
      }
      save({ ...record, sent })
    }
    let answer
    try {
      answer = await send({
        schema: 1,
        epoch: record.epoch,
        since: record.cursor,
        joined: record.joined,
        changes: changes.map(({ change }) => change),
      })
    } catch (error) {
      if (!(error instanceof ChoicesRefusal) || (error.reason === "resync" && hasRejoined)) {
        throw error
      }
      if (error.reason === "erased") {
        return "erased"
      }
      hasRejoined = true
      const current = load()
      if (!current) {
        return "stopped"
      }
      save({ ...createChoicesRecord(current.account), edits: current.edits })
      continue
    }
    checkAnswer(answer, record.cursor)
    const current = load()
    if (!current || current.epoch !== record.epoch || current.cursor !== record.cursor) {
      return "stopped" // turned off, or off and on again, while the server answered
    }
    save(takeAnswer(current, answer, kinds, now()))
    isPageLeft = answer.more === true
  }
  throw new Error("The choices did not settle")
}

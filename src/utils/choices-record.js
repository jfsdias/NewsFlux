// What this device and the server last agreed about the reader's choices, and what was changed here
// since (ADR 0006). Pure, as the exchange in `choices-sync.js` that uses it.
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
//   heard(theirs)   told what the server holds of an item, once it was put together with what is here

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
 *   heard?: (theirs: any) => void,
 * }} ChoiceKind
 * @typedef {[rev: number, print: string, expiresAt?: number]} SeenRow
 * @typedef {[at: number, print: string, expiresAt?: number]} Edit when the reader left the item as
 *   the print says; `expiresAt` only for what was there before this device joined
 * @typedef {{
 *   version: 1, account: string, epoch: string | null, cursor: number, joined: boolean,
 *   isDated: boolean, formerEpoch: string | null, unheard: string[],
 *   seen: Record<string, SeenRow>, edits: Record<string, Edit>, sent: Record<string, string[]>,
 *   refused: Record<string, string>, isShort: boolean,
 * }} ChoicesRecord `isDated`: what was here before joining has its own date in `edits`. While a device
 *   joins again, `formerEpoch` is the one it knew and `unheard` what the server has yet to name.
 */

const RECORD_VERSION = 1

export const idOf = (kind, key) => `${kind}|${key}`
export const keyOfId = (kind, id) => id.slice(kind.length + 1)
export const isOfKind = (kind, id) => id.startsWith(`${kind}|`)
export const isCount = (value) => Number.isSafeInteger(value) && value >= 0
export const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value)

/** Nothing there, on either side. */
export const NOTHING = ""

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
  isDated: false,
  formerEpoch: null,
  unheard: [],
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
  Array.isArray(edit) &&
  isCount(edit[0]) &&
  isPrint(edit[1]) &&
  (edit.length === 2 || isCount(edit[2]))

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
    [value.epoch, value.formerEpoch].every((epoch) => epoch === null || isPrint(epoch)) &&
    Array.isArray(value.unheard) &&
    value.unheard.every((id) => isPrint(id))
  if (!isWhole) {
    return createChoicesRecord(account) // what was agreed is unknown: join again
  }
  return {
    version: RECORD_VERSION,
    account,
    epoch: value.epoch,
    cursor: value.cursor,
    joined: value.joined === true,
    isDated: value.isDated === true,
    formerEpoch: value.formerEpoch,
    unheard: value.unheard,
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

/** Nothing of the kind is here, and not because the reader deleted it. */
const isGone = (kind) => {
  const shown = kind.read()
  return shown === null || (shown.size === 0 && kind.isLost())
}

/**
 * What this device shows that is not what it last agreed on.
 *
 * @param {ChoicesRecord} record
 * @param {ChoiceKind[]} kinds
 * @param {number} now
 */
export const findDifferences = (record, kinds, now) => {
  const differences = []
  for (const kind of kinds) {
    const local = kind.read() ?? new Map()
    for (const [key, value] of local) {
      const id = idOf(kind.kind, key)
      const row = record.seen[id]
      const print = fingerprint(value)
      if (print !== (row?.[1] ?? NOTHING)) {
        differences.push({
          id,
          kind: kind.kind,
          key,
          value,
          print,
          base: row?.[0] ?? 0,
          date: kind.dateOf?.(value) ?? 0,
          expiresAt: kind.expiresAt?.(value) ?? null,
          hasRunOut: false,
        })
      }
    }
    if (isGone(kind)) {
      continue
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
          expiresAt: null,
          hasRunOut,
        })
      }
    }
  }
  return differences
}

/**
 * Before this device joins, what is already here gets its own date, or 0 when it has none: what the
 * reader changes while it joins can then be told from it.
 *
 * @param {ChoicesRecord} record
 * @param {ChoiceKind[]} kinds
 * @param {number} now
 * @returns {ChoicesRecord}
 */
export const giveDates = (record, kinds, now) => {
  if (record.joined || record.isDated) {
    return record
  }
  const edits = { ...record.edits }
  for (const { date, expiresAt, id, print } of findDifferences(record, kinds, now)) {
    edits[id] ??= expiresAt === null ? [date, print] : [date, print, expiresAt]
  }
  return { ...record, edits, isDated: true }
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
  const edits = {}
  for (const { hasRunOut, id, print } of findDifferences(record, kinds, now)) {
    const noted = record.edits[id]
    if (!record.joined && !record.isDated && !noted) {
      continue // the choices of before have no time of their own yet
    }
    if (hasRunOut) {
      edits[id] = [0, NOTHING] // a mute that ran out is not a wish: it gives way to anything
    } else {
      edits[id] = noted?.[1] === print ? noted : [now, print]
    }
  }
  const gone = kinds.filter((kind) => isGone(kind))
  for (const [id, noted] of Object.entries(record.edits)) {
    if (edits[id]) {
      continue
    }
    if (gone.some(({ kind }) => isOfKind(kind, id))) {
      edits[id] = noted // it cannot be told now what became of it
    } else if (!record.joined && !record.seen[id]) {
      // Deleted before this device agreed on anything about it: only the note can tell.
      const [, print, expiresAt] = noted
      if (print === NOTHING) {
        edits[id] = noted
      } else if (expiresAt === undefined || expiresAt > now) {
        edits[id] = [now, NOTHING]
      }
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
export const askAgainForLost = (record, kinds) => {
  const rows = Object.entries({ ...(record.joined ? {} : record.edits), ...record.seen })
  const lost = kinds.filter(
    (kind) =>
      isGone(kind) && rows.some(([id, row]) => isOfKind(kind.kind, id) && row[1] !== NOTHING),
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
    unheard: record.unheard.filter((id) => isKept(id)),
  }
}

/**
 * Asks for everything, from the first page.
 *
 * @param {ChoicesRecord} record
 * @returns {ChoicesRecord}
 */
export const joinAgain = (record) => ({
  ...record,
  epoch: null,
  cursor: 0,
  joined: false,
  formerEpoch: record.epoch ?? record.formerEpoch,
  unheard: Object.keys(record.seen),
  refused: {},
  isShort: false,
})

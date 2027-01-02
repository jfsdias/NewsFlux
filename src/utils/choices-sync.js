// How this device and the server agree about the reader's choices (ADR 0006). Pure: it knows neither
// the storage, nor the network, nor the clock; they are handed in, so every rule can be tested.
/* eslint-disable import/extensions -- Native Node ESM tests import sibling helpers directly. */
import {
  askAgainForLost,
  findDifferences,
  fingerprint,
  giveDates,
  idOf,
  isCount,
  isOfKind,
  isRecord,
  joinAgain,
  keyOfId,
  noteEdits,
  NOTHING,
} from "./choices-record.js"
/* eslint-enable import/extensions */

/**
 * @typedef {import("./choices-record.js").ChoiceKind} ChoiceKind
 * @typedef {import("./choices-record.js").ChoicesRecord} ChoicesRecord
 * @typedef {import("./choices-record.js").Edit} Edit
 * @typedef {{ kind: string, key: string, rev: number, at: number, value: any }} ServerItem
 */

const MAX_CHANGES = 200
const MAX_REQUEST_BYTES = 256 * 1024
// Above what a full account needs; only a server that contradicts itself gets there.
const MAX_ROUNDS = 80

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
 * @param {(edits: [id: string, edit: Edit | null][]) => void} intend keeps what is about to be put here
 */
const takeKind = (record, kind, items, intend) => {
  const local = kind.read() ?? new Map()
  const upserts = new Map()
  const removed = new Set()
  /** @type {{ id: string, item: ServerItem, minePrint: string, keptPrint: string, theirs?: any, editedAt?: number, print?: string }[]} */
  const written = []
  const twins = []
  const heard = []
  const tellHeard = () => {
    for (const theirs of heard) {
      kind.heard?.(theirs)
    }
  }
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
    heard.push(theirs)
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
    const noted = record.edits[id]
    const isDeletedHere = !row && mine === undefined && noted?.[1] === NOTHING
    const isChangedHere = isDeletedHere || minePrint !== (row?.[1] ?? NOTHING)
    const mineAt = noted?.[0] ?? (mine === undefined ? 0 : (kind.dateOf?.(mine) ?? 0))
    const sides = { mine, theirs, mineAt, theirsAt: item.at, isJoining: row === undefined }
    const kept = isChangedHere ? (kind.merge ?? keepLater)(sides) : theirs
    const keptPrint = fingerprint(kept)
    if (keptPrint === theirPrint) {
      put(key, theirs)
      const twin =
        mine === undefined && theirs !== undefined ? kind.twinOf?.(local, theirs) : undefined
      if (twin !== undefined && !record.seen[idOf(kind.kind, twin)]) {
        removed.add(twin)
        twins.push(idOf(kind.kind, twin))
      }
      written.push({ id, item, minePrint, keptPrint, theirs })
    } else if (keptPrint === minePrint) {
      agree(id, item, theirPrint, theirs)
      record.edits[id] = [mineAt, minePrint]
    } else {
      put(key, kept)
      written.push({
        id,
        item,
        minePrint,
        keptPrint,
        editedAt: Math.max(mineAt, item.at),
        print: theirPrint,
      })
    }
  }

  if (upserts.size === 0 && removed.size === 0) {
    tellHeard()
    return
  }
  for (const twin of twins) {
    delete record.edits[twin] // the app took it away, not the reader
  }
  intend([
    ...twins.map((twin) => /** @type {[string, null]} */ ([twin, null])),
    ...written.map(({ editedAt, id, item, keptPrint }) => {
      /** @type {[string, Edit]} */
      const intent = [id, [editedAt ?? item.at, keptPrint]]
      return intent
    }),
  ])
  if (!kind.write(upserts, removed)) {
    // As if it had not been heard of: what is here stays, is not sent over it, and it is asked for
    // again the next time the app opens.
    record.isShort = true
    for (const { id, minePrint } of written) {
      record.refused[id] = minePrint
    }
    return
  }
  tellHeard()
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
 * Joining again. With the epoch this device knew, the server only forgot old deletions: what was
 * agreed still holds, and what it does not name by the last page was deleted elsewhere. Another epoch
 * is another history, of which nothing is known: all of it is new, on both sides.
 *
 * @param {ChoicesRecord} record
 * @param {{ epoch: string }} answer
 * @param {ChoiceKind[]} kinds
 * @param {number} now
 * @returns {ChoicesRecord}
 */
const meetAgain = (record, { epoch }, kinds, now) => {
  if (record.formerEpoch === null || record.formerEpoch === epoch) {
    return { ...record, formerEpoch: null }
  }
  const unknown = { ...record, formerEpoch: null, isDated: false, seen: {}, unheard: [] }
  return giveDates(unknown, kinds, now)
}

/**
 * @param {ChoicesRecord} record
 * @param {{ epoch: string, cursor: number, more: boolean, items: ServerItem[], conflicts: ServerItem[], refused: { kind: string, key: string }[] }} answer
 * @param {ChoiceKind[]} kinds
 * @param {number} now
 * @param {(record: ChoicesRecord) => void} save
 * @returns {ChoicesRecord}
 */
const takeAnswer = (record, answer, kinds, now, save) => {
  const noted = noteEdits(record, kinds, now) // changed while the server answered
  const met = meetAgain(noted, answer, kinds, now)
  const items = getNewestItems(answer)
  const named = new Set(items.map(({ key, kind }) => idOf(kind, key)))
  const unheard = met.unheard.filter((id) => !named.has(id))
  const isJoined = !met.joined && !answer.more
  const next = {
    ...met,
    epoch: answer.epoch,
    cursor: answer.cursor,
    joined: met.joined || isJoined,
    unheard: isJoined ? [] : unheard,
    seen: { ...met.seen },
    edits: { ...met.edits },
    refused: { ...met.refused },
  }
  // Kept before anything is put in place: if the next record cannot be, what the server sent would
  // pass for a change the reader made here, and undo a later one made elsewhere.
  const intended = { ...noted, edits: { ...noted.edits } }
  const intend = (edits) => {
    for (const [id, edit] of edits) {
      if (edit) {
        intended.edits[id] = edit
      } else {
        delete intended.edits[id]
      }
    }
    save({ ...intended, edits: { ...intended.edits } })
  }
  for (const kind of kinds) {
    const forgotten = isJoined ? unheard.filter((id) => isOfKind(kind.kind, id)) : []
    const own = [
      ...items.filter((item) => item.kind === kind.kind),
      ...forgotten.map((id) => ({
        kind: kind.kind,
        key: keyOfId(kind.kind, id),
        rev: 0,
        at: 0,
        value: null,
      })),
    ]
    takeKind(next, kind, own, intend)
  }
  for (const { key, kind } of answer.refused) {
    const id = idOf(kind, key)
    next.refused[id] = record.sent[id]?.at(-1) ?? NOTHING
  }
  if (!answer.more) {
    next.sent = {} // whatever arrived has been seen by now
  }
  for (const { date, id, print } of findDifferences(next, kinds, now)) {
    const edit = next.edits[id]
    if (edit?.[1] === print) {
      continue
    }
    const at = edit?.[0] ?? (isJoined ? date : undefined)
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

/** False when sharing was turned off and on again while the server answered. */
const isSameTalk = (current, record) =>
  current.epoch === record.epoch && current.cursor === record.cursor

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
    const kept = load()
    if (!kept) {
      return "stopped"
    }
    // Cut short between two pages, perhaps long ago: what the first ones said may have been deleted
    // since, and forgotten.
    const stored = isFirst && !kept.joined && kept.epoch !== null ? joinAgain(kept) : kept
    if (kinds.some((kind) => kind.read() === null)) {
      return "unreadable"
    }
    const asked = askAgainForLost(stored, kinds)
    const record = noteEdits(giveDates(asked, kinds, now()), kinds, now())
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
    if (record !== kept || changes.length > 0) {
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
      if (!(error instanceof ChoicesRefusal)) {
        throw error
      }
      const current = load()
      if (!current || !isSameTalk(current, record)) {
        return "stopped"
      }
      if (error.reason === "erased") {
        return "erased"
      }
      if (hasRejoined) {
        throw error
      }
      hasRejoined = true
      save(joinAgain(current))
      continue
    }
    checkAnswer(answer, record.cursor)
    const current = load()
    if (!current || !isSameTalk(current, record)) {
      return "stopped"
    }
    save(takeAnswer(current, answer, kinds, now(), save))
    isPageLeft = answer.more === true
  }
  throw new Error("The choices did not settle")
}

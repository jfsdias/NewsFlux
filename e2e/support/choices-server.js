// The server half of the choices (ADR 0006) in memory, for the tests of the app. It answers as
// services/reading_signals/choices.py does; both replay services/reading_signals/tests/choices_contract.json.

const MAX_PAGE_ITEMS = 200
const MAX_CHANGES = 200
const MAX_KEY_LENGTH = 300
const MAX_VALUE_BYTES = 64 * 1024

const refuse = (error) => ({ status: 409, answer: { error } })
const INVALID = { status: 400, answer: { error: "invalid_choices" } }
const isCount = (value) => Number.isSafeInteger(value) && value >= 0
const isItem = ({ at, base, key, kind, value }) =>
  /^[a-z-]{1,32}$/u.test(kind) &&
  key.length > 0 &&
  key.length <= MAX_KEY_LENGTH &&
  key.isWellFormed() && // half an emoji is no key
  isCount(base) &&
  isCount(at) &&
  new TextEncoder().encode(JSON.stringify(value)).length <= MAX_VALUE_BYTES
const isEnvelope = ({ changes, epoch, joined, schema, since }) =>
  schema === 1 &&
  (epoch === null ? since === 0 && joined === false : typeof epoch === "string") &&
  typeof joined === "boolean" &&
  isCount(since) &&
  Array.isArray(changes) &&
  changes.length <= MAX_CHANGES &&
  new Set(changes.map(({ key, kind }) => `${kind}|${key}`)).size === changes.length
const publicItem = ({ at, key, kind, rev, value }) => ({ kind, key, rev, at, value })

export const createChoicesServer = ({ now = Date.now, pageItems = MAX_PAGE_ITEMS } = {}) => {
  let account = null
  let epochs = 0
  const requests = []

  const startEpoch = (cause, { items = new Map(), purgedRev = 0, rev = 0 } = {}) => {
    epochs += 1
    account = { epoch: `epoch-${epochs}`, cause, items, purgedRev, rev }
  }

  const sync = ({ changes, epoch, joined, since }) => {
    if (!account) {
      if (epoch !== null) {
        return refuse("resync")
      }
      startEpoch("new")
    }
    if (epoch !== null && epoch !== account.epoch) {
      return refuse(account.cause === "erased" ? "erased" : "resync")
    }
    if (since > account.rev) {
      startEpoch("restored", account)
      return refuse("resync")
    }
    if (joined && since < account.purgedRev) {
      return refuse("resync")
    }
    const conflicts = []
    const refused = []
    for (const change of changes) {
      const { at, base, key, kind, value } = change
      const id = `${kind}|${key}`
      const known = account.items.get(id)
      if (!isItem(change)) {
        refused.push({ kind, key, reason: "invalid" })
      } else if (base !== (known?.rev ?? 0)) {
        conflicts.push(known ? publicItem(known) : { kind, key, rev: 0, at: 0, value: null })
      } else if (known || value !== null) {
        account.rev += 1
        account.items.set(id, { kind, key, rev: account.rev, at: Math.min(at, now()), value })
      }
    }
    const news = [...account.items.values()]
      .filter(({ rev }) => rev > since)
      .toSorted((a, b) => a.rev - b.rev)
    const items = news.slice(0, pageItems).map((item) => publicItem(item))
    const more = news.length > items.length
    const cursor = more ? items.at(-1).rev : account.rev
    return {
      status: 200,
      answer: { schema: 1, epoch: account.epoch, cursor, more, items, conflicts, refused },
    }
  }

  const reset = () => {
    const deleted = account?.items.size ?? 0
    startEpoch("erased", { ...account, items: new Map() })
    return { status: 200, answer: { deleted } }
  }

  return {
    requests,
    /** What the server holds now, by kind and key. */
    get values() {
      const live = [...(account?.items.values() ?? [])].filter(({ value }) => value !== null)
      return Object.fromEntries(live.map(({ key, kind, value }) => [`${kind}|${key}`, value]))
    },
    /** As when the owner puts a copy of an earlier day in place. */
    copy: () => structuredClone(account),
    restore: (copy) => {
      account = structuredClone(copy)
      if (account) {
        startEpoch("restored", account) // the service notices it as it starts
      }
    },
    /** As when the deletions are so old that the service forgot them. */
    forgetDeletions: () => {
      const gone = [...(account?.items ?? [])].filter(([, { value }]) => value === null)
      for (const [id, { rev }] of gone) {
        account.items.delete(id)
        account.purgedRev = Math.max(account.purgedRev, rev)
      }
    },
    answer: (path, body) => {
      requests.push({ path, body })
      if (path === "/v1/choices/reset") {
        return reset()
      }
      return isEnvelope(body) ? sync(body) : INVALID
    },
  }
}

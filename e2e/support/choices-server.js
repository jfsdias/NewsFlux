// The server half of the choices (ADR 0006) in memory, for the tests of the app. It answers as
// services/reading_signals/choices.py does; both replay services/reading_signals/tests/choices_contract.json.

const MAX_PAGE_ITEMS = 200

const refuse = (error) => ({ status: 409, answer: { error } })
const publicItem = ({ at, key, kind, rev, value }) => ({ kind, key, rev, at, value })

export const createChoicesServer = ({ now = Date.now, pageItems = MAX_PAGE_ITEMS } = {}) => {
  let account = null
  let epochs = 0
  const requests = []

  const startEpoch = (cause, items = new Map(), rev = 0) => {
    epochs += 1
    account = { epoch: `epoch-${epochs}`, cause, items, rev }
  }

  const sync = ({ changes, epoch, since }) => {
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
      startEpoch("restored", account.items, account.rev)
      return refuse("resync")
    }
    const conflicts = []
    for (const { at, base, key, kind, value } of changes) {
      const id = `${kind}|${key}`
      const known = account.items.get(id)
      if (base !== (known?.rev ?? 0)) {
        if (known) {
          conflicts.push(publicItem(known))
        }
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
      answer: { schema: 1, epoch: account.epoch, cursor, more, items, conflicts, refused: [] },
    }
  }

  const reset = () => {
    const deleted = account?.items.size ?? 0
    startEpoch("erased")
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
        startEpoch("restored", account.items, account.rev) // the service notices it as it starts
      }
    },
    answer: (path, body) => {
      requests.push({ path, body })
      return path === "/v1/choices/reset" ? reset() : sync(body)
    },
  }
}

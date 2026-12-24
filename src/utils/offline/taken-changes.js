// The app's own changes move the server's time of an entry too, so from the first one on that time
// says nothing about other devices. The next sync brings a time that does.
export const withOwnChange = (entry, updates) => ({ ...entry, ...updates, changed_here: true })

const add = (changes, entryId, updates) =>
  changes.set(entryId, { ...changes.get(entryId), ...updates })

const applyTo = (entry, changes) => {
  const updates = changes.get(entry.id)
  return updates ? withOwnChange(entry, updates) : entry
}

// Changes that the server took, by entry ID, until lists that have them are in the copy. An answer
// from before them is not the last word on those entries.
export const createTakenChanges = () => {
  let beforeLists = new Map()
  let sinceLists = new Map()
  let hasAny = false

  return {
    note: (entryIds, updates) => {
      hasAny = true
      for (const entryId of entryIds) {
        add(sinceLists, entryId, updates)
      }
    },
    // A sync asks for its lists: they have everything noted so far, if they arrive.
    listsAsked: () => {
      for (const [entryId, updates] of sinceLists) {
        add(beforeLists, entryId, updates)
      }
      sinceLists = new Map()
    },
    listsKept: () => {
      beforeLists = new Map()
    },
    // For an entry of those lists, and for one of an answer that may be older still.
    applyToListed: (entry) => applyTo(entry, sinceLists),
    applyToOlder: (entry) => applyTo(applyTo(entry, beforeLists), sinceLists),
    hasAny: () => hasAny,
    clear: () => {
      beforeLists = new Map()
      sinceLists = new Map()
    },
  }
}

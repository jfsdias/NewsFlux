// One origin can have several tabs using the offline store. Notify after the operation's writes
// commit. A later foreground check also notices writes whose messages never arrived.
const createCopyRevision = (channel) => {
  let known = null
  let missed = false
  let changedHere = false

  const noteWrite = (revision) => {
    if (revision === undefined) {
      return
    }
    missed ||= known !== null && revision !== known + 1
    known = revision
    changedHere = true
  }

  return {
    announce: () => {
      if (changedHere) {
        changedHere = false
        channel?.postMessage(null)
      }
    },
    check: async (store) => {
      const latest = await store.getRevision()
      const changed = missed || (known !== null && latest !== known)
      known = latest
      missed = false
      return changed
    },
    hasMissedChanges: () => missed,
    track: (store) => ({
      ...store,
      write: async (...args) => noteWrite(await store.write(...args)),
      clear: async (...args) => noteWrite(await store.clear(...args)),
    }),
  }
}

export default createCopyRevision

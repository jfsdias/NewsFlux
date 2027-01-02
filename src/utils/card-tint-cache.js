const MAX_FINISHED_TINTS = 300

const createTintCache = (sample) => {
  const finished = new Map()
  const inFlight = new Map()
  const request = (key, ...input) => {
    if (finished.has(key)) {
      const tint = finished.get(key)
      finished.delete(key)
      finished.set(key, tint)
      return Promise.resolve(tint)
    }
    if (inFlight.has(key)) {
      return inFlight.get(key)
    }
    const result = sample(...input)
      .then((tint) => {
        finished.set(key, tint)
        if (finished.size > MAX_FINISHED_TINTS) {
          finished.delete(finished.keys().next().value)
        }
        return tint
      })
      .finally(() => inFlight.delete(key))
    inFlight.set(key, result)
    return result
  }
  return { peek: (key) => finished.get(key), request }
}

export default createTintCache

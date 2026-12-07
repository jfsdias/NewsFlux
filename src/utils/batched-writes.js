// Collects keyed writes and hands them over together once the window has passed: the first
// queued write arms one timer, later writes in the window join it, the latest value per key wins.
// Timers are injectable for tests.
const createBatchedWrites = (write, waitMs, { setTimer = globalThis.setTimeout } = {}) => {
  let pending = new Map()
  let armed = false

  const flush = () => {
    armed = false
    const batch = pending
    pending = new Map()
    if (batch.size > 0) {
      write(batch)
    }
  }

  const queue = (key, value) => {
    pending.set(key, value)
    if (!armed) {
      armed = true
      setTimer(flush, waitMs)
    }
  }

  return { queue }
}

export default createBatchedWrites

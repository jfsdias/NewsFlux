// Leading + trailing throttle: the first call runs immediately, calls inside the window collapse
// into one trailing run, so the latest state is still written. Timers are injectable for tests.
const createThrottle = (
  callback,
  waitMs,
  { now = Date.now, setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout } = {},
) => {
  let lastRun = Number.NEGATIVE_INFINITY
  let timer = /** @type {ReturnType<typeof setTimeout> | null} */ (null)

  const run = () => {
    timer = null
    lastRun = now()
    callback()
  }

  const call = () => {
    const remaining = waitMs - (now() - lastRun)
    if (remaining <= 0) {
      if (timer !== null) {
        clearTimer(timer)
      }
      run()
    } else if (timer === null) {
      timer = setTimer(run, remaining)
    }
  }

  // Run a pending trailing call now (tab hidden, list unmounted) so the last position is not lost.
  const flush = () => {
    if (timer !== null) {
      clearTimer(timer)
      run()
    }
  }

  const cancel = () => {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
  }

  return { call, flush, cancel }
}

export default createThrottle

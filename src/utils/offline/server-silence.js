// Tells a server that is only slow from one that is not there. A weak signal, a Wi-Fi without
// internet or a dropped VPN leave requests without an answer, and the browser gives up on each only
// after a minute or more: the offline copy cannot wait for that.
import { authState } from "@/store/authState"
import { checkMinifluxCompatibility } from "@/utils/miniflux-compatibility"
import { createSafeRequestError } from "@/utils/safe-request-error"

// `quiet`: how long a request goes unanswered before the server is asked for a sign of life.
// `sign`: how long the server then has to give one.
const USUAL_LIMITS = { quiet: 4000, sign: 3000 }
// After the server answered something the app had given up on.
const SLOW_CONNECTION_LIMITS = { quiet: 8000, sign: 5000 }
const SLOW_CONNECTION_MS = 10 * 60 * 1000

let slowUntil = 0
/** @type {Promise<boolean> | null} */
let asking = null

const getLimits = () => (Date.now() < slowUntil ? SLOW_CONNECTION_LIMITS : USUAL_LIMITS)

// The app was too quick to give up: for a while it waits longer, so that a connection that is slow
// but alive does not keep moving the screen between the copy and the server.
export const noteSlowConnection = () => {
  slowUntil = Date.now() + SLOW_CONNECTION_MS
}

const askForSign = async () => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), getLimits().sign)
  try {
    await checkMinifluxCompatibility(authState.get(), { signal: controller.signal })
    return true
  } catch (error) {
    // Any answer is a sign, a refusal too.
    return Boolean(error?.status)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Whether the server answers at all, in a few seconds at most. Requests that wait at the same time
 * share one question.
 */
export const isServerThere = () => {
  asking ??= askForSign().finally(() => {
    asking = null
  })
  return asking
}

const settlesWithin = async (settled, milliseconds) => {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), milliseconds)
  })
  try {
    return await Promise.race([settled, limit])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Waits for `request` and says whether it was left without an answer: false once it settles, true
 * once the server gives no sign of life either. With `limit` (milliseconds) nobody asks the server:
 * the time alone decides.
 *
 * @param {Promise<unknown>} request
 * @param {{ limit?: number }} [options]
 */
export const isLeftUnanswered = async (request, { limit } = {}) => {
  const settled = request.then(
    () => true,
    () => true,
  )
  if (limit !== undefined) {
    return !(await settlesWithin(settled, limit))
  }
  while (!(await settlesWithin(settled, getLimits().quiet))) {
    // An answer that comes while the server is being asked is the best sign.
    if (!(await Promise.race([settled, isServerThere()]))) {
      return true
    }
  }
  return false
}

/**
 * Makes the request of `send(signal)` and ends it, as one the server never answered, when it is left
 * without an answer. `signal` ends it too.
 *
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} send
 * @param {AbortSignal} [signal]
 */
export const requestWhileAnswering = async (send, signal) => {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) {
    abort()
  }
  signal?.addEventListener("abort", abort)
  try {
    const request = send(controller.signal)
    if (await isLeftUnanswered(request)) {
      abort()
      throw createSafeRequestError({ networkUnavailable: true })
    }
    return await request
  } finally {
    signal?.removeEventListener("abort", abort)
  }
}

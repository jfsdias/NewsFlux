// The first seconds of a visit, while the server is asked for a sign of life. The app is on the
// screen already (see ../verified-server.js): what it asks for meanwhile waits less than usual, and
// a small notice says why nothing has come yet.
import { setConnecting } from "@/store/offlineState"

// How long the server may leave everything unanswered before the copy stands in.
export const OPENING_LIMIT_MS = 2500
// A server that answers in the usual time never shows the notice.
const NOTICE_MS = 1000

/** @type {{ silence: Promise<boolean>, end: () => void } | null} */
let opening = null

/** The server answered something, or cannot be reached: from now on the usual limits count. */
export const endOpening = () => opening?.end()

/** Starts the opening. `check` is the question the server was asked for it. */
export const beginOpening = (check) => {
  endOpening()
  const controller = new AbortController()
  const { signal } = controller
  const silence = new Promise((resolve) => {
    const notice = setTimeout(() => setConnecting(true), NOTICE_MS)
    const limit = setTimeout(() => resolve(true), OPENING_LIMIT_MS)
    signal.addEventListener("abort", () => {
      clearTimeout(notice)
      clearTimeout(limit)
      setConnecting(false)
      resolve(false)
    })
  })
  const end = () => {
    controller.abort()
    if (opening?.silence === silence) {
      opening = null
    }
  }
  opening = { silence, end }
  void check.then(end, end)
}

/** Whether the opening ran out with neither `request` nor anything else answered. */
export const isSilentOpening = async (request) => {
  if (!opening) {
    return false
  }
  const settled = request.then(
    () => false,
    () => false,
  )
  return Promise.race([settled, opening.silence])
}

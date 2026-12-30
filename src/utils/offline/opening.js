// The first seconds of a visit, while the server is asked for a sign of life. The app is on the
// screen already (see ../verified-server.js): what it asks for meanwhile waits less than usual, and
// a small notice says why nothing has come yet.
import { setConnecting } from "@/store/offlineState"

// How long the server may leave everything unanswered before the copy stands in.
export const OPENING_LIMIT_MS = 2500
// A server that answers in the usual time never shows the notice.
const NOTICE_MS = 1000

/** @type {{ silence: Promise<boolean>, end: () => void, isOver: boolean } | null} */
let opening = null

/** The server answered something, or the session is over: nothing is being waited for any more. */
export const endOpening = () => opening?.end()

/** Starts the opening. `check` is the question the server was asked for it. */
export const beginOpening = (check) => {
  endOpening()
  const controller = new AbortController()
  const { signal } = controller
  const current = { silence: Promise.resolve(false), end: () => controller.abort(), isOver: false }
  current.silence = new Promise((resolve) => {
    const notice = setTimeout(() => setConnecting(true), NOTICE_MS)
    const limit = setTimeout(() => {
      // Only for what waits by now. A later request has the usual limits: a check that was lost on
      // the way must not keep the copy on the screen once the server is back.
      current.isOver = true
      resolve(true)
    }, OPENING_LIMIT_MS)
    signal.addEventListener("abort", () => {
      clearTimeout(notice)
      clearTimeout(limit)
      setConnecting(false)
      resolve(false)
      if (opening === current) {
        opening = null
      }
    })
  })
  opening = current
  void check.then(current.end, current.end)
}

/** Whether the opening ran out with neither `request` nor anything else answered. */
export const isSilentOpening = async (request) => {
  if (!opening || opening.isOver) {
    return false
  }
  const settled = request.then(
    () => false,
    () => false,
  )
  return Promise.race([settled, opening.silence])
}

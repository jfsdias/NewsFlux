/**
 * Hold-to-summarize in the reader (docs/design/morning-edition.md, stage 3): the timing and
 * threshold rules of one press, with the clock and timers injected so they can be tested.
 *
 * A touch or pen press that stays within HOLD_MOVE_TOLERANCE_PX of where it started shows the
 * ripple at HOLD_REVEAL_MS and fires once at HOLD_FIRE_MS. Moving further, a second finger, a text
 * selection, a scroll or an early release call it off silently. Mouse presses are ignored: the
 * desktop has the Summarize command.
 *
 * Phases: idle → pending → revealed → fired, or → cancelled from pending/revealed. A fired or
 * cancelled press stays so until its pointer lifts, so it can neither fire twice nor resume.
 */
export const HOLD_REVEAL_MS = 550
export const HOLD_FIRE_MS = 1200
export const HOLD_MOVE_TOLERANCE_PX = 10

const IDLE = Object.freeze({ phase: "idle" })

const isActive = (state) => state.phase === "pending" || state.phase === "revealed"

/**
 * Whether the reader listens for a hold at all. A hold only ever opens a summary, so it exists only
 * while the sheet has something to show (AI on, a provisioned key, the body on screen; in the phone
 * app also what is missing before it can write); otherwise a held finger is just a held finger: no ripple, no sheet, no error. The lightbox owns its touches.
 *
 * @param {{ canSummarize: boolean, bodyPending?: boolean, photoSliderVisible?: boolean }} reader
 */
export const isReaderHoldEnabled = ({
  bodyPending = false,
  canSummarize,
  photoSliderVisible = false,
}) => canSummarize === true && !bodyPending && !photoSliderVisible

/** Share of the whole hold that has passed, 0 → 1. */
export const holdProgress = (elapsedMs) => Math.min(1, Math.max(0, elapsedMs / HOLD_FIRE_MS))

/**
 * @param {{
 *   now?: () => number,
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout,
 *   onChange?: (state: object) => void,
 *   onFire?: (state: object) => void,
 * }} options
 */
export const createHoldController = ({
  clearTimer = globalThis.clearTimeout,
  now = () => performance.now(),
  onChange = () => {},
  onFire = () => {},
  setTimer = globalThis.setTimeout,
} = {}) => {
  let state = IDLE
  let timer = null

  const clearPending = () => {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
  }

  const setState = (next) => {
    if (next === state) {
      return
    }
    const previous = state
    state = next
    if (!isActive(state)) {
      clearPending()
    }
    if (next.phase !== previous.phase) {
      onChange(state)
      if (next.phase === "fired") {
        onFire(state)
      }
    }
  }

  // Re-reads the clock, moves the phase on, and waits for the next threshold. A timer may run late
  // (the hold then fires late) or early (it simply waits for the rest).
  const tick = () => {
    timer = null
    if (!isActive(state)) {
      return
    }
    const elapsed = now() - state.startedAt
    if (elapsed >= HOLD_FIRE_MS) {
      setState({ ...state, phase: "fired" })
      return
    }
    if (elapsed >= HOLD_REVEAL_MS && state.phase === "pending") {
      setState({ ...state, phase: "revealed", revealedAt: now() })
    }
    const nextAt = state.phase === "pending" ? HOLD_REVEAL_MS : HOLD_FIRE_MS
    timer = setTimer(tick, Math.max(0, nextAt - elapsed))
  }

  const cancel = (reason = "cancel") => {
    if (isActive(state)) {
      setState({ ...state, phase: "cancelled", reason })
    }
  }

  return {
    getState: () => state,

    down: ({ pointerId, pointerType, x, y }) => {
      if (pointerType === "mouse") {
        return
      }
      if (state.phase !== "idle") {
        // Another finger on the glass: a pinch or a two-finger scroll, never a hold.
        cancel("multi-touch")
        return
      }
      setState({ phase: "pending", pointerId, startedAt: now(), x, y })
      clearPending()
      timer = setTimer(tick, HOLD_REVEAL_MS)
    },

    move: ({ pointerId, x, y }) => {
      if (!isActive(state) || pointerId !== state.pointerId) {
        return
      }
      if (Math.hypot(x - state.x, y - state.y) > HOLD_MOVE_TOLERANCE_PX) {
        cancel("move")
      }
    },

    up: ({ pointerId }) => {
      if (state.phase === "idle" || pointerId !== state.pointerId) {
        return
      }
      setState(IDLE)
    },

    cancel,

    dispose: () => {
      clearPending()
      state = IDLE
    },
  }
}

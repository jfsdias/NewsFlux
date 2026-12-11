import { persistentAtom } from "@nanostores/persistent"

// The immersive reader's first-run coach mark shows once. Seeing it (Skip, Escape or a tap
// outside) stores "1"; Settings › Article view can play it again by clearing the flag.
export const readerCoachSeenState = persistentAtom("reader-coach-seen", false, {
  encode: (value) => (value ? "1" : "0"),
  decode: (value) => value === "1",
})

export const markReaderCoachSeen = () => readerCoachSeenState.set(true)

export const replayReaderCoach = () => readerCoachSeenState.set(false)

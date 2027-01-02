import { persistentAtom } from "@nanostores/persistent"
import { atom, computed } from "nanostores"

import { homeIdentityState } from "@/store/homePageState"
import { getHomeIdentityKey } from "@/utils/home-page"
import { addMute, getActiveMutes, removeMute, sanitizeMutes } from "@/utils/mutes"

// Kept on the device, like Smart Views (docs/SMART_VIEWS_STORAGE.md): not encrypted, never written to
// Miniflux, and shared only when the reader turns that on (docs/CHOICES_SYNC.md). Expired mutes are
// ignored by every reader (see `activeMutesState`) and removed from storage by the sweep in
// MutedNotice.
export const muteState = persistentAtom("mutes-v1", [], {
  encode: (value) => JSON.stringify(sanitizeMutes(value)),
  decode: (value) => {
    try {
      return sanitizeMutes(JSON.parse(value))
    } catch {
      return []
    }
  },
})

// Source mutes are tied to the account they were created in, so a feed id from another account
// on this browser never matches.
export const muteScopeState = computed(homeIdentityState, (identity) =>
  getHomeIdentityKey(identity),
)

// "Now" for everything derived from mutes. Components and stores must not read the clock while
// rendering, so it is ticked when mutes change, when one expires and when the page is shown again.
export const muteClockState = atom(Date.now())
const tickMuteClock = () => muteClockState.set(Date.now())

// The source offered to the "Mute this source" dialog, or null when it is closed.
export const muteSourceRequestState = atom(
  /** @type {{ id: string | number, title?: string } | null} */ (null),
)
export const requestMuteSource = (feed) => muteSourceRequestState.set(feed)
export const closeMuteSourceRequest = () => muteSourceRequestState.set(null)

export const addMuteRule = (input) => {
  tickMuteClock()
  muteState.set(addMute(muteState.get(), input, muteClockState.get()))
}
export const unmute = (id) => muteState.set(removeMute(muteState.get(), id))
export const pruneExpiredMutes = () => {
  tickMuteClock()
  const active = getActiveMutes(muteState.get(), muteClockState.get())
  if (active !== muteState.get()) {
    muteState.set(active)
  }
}
export const activeMutesState = computed([muteState, muteClockState], (mutes, now) =>
  getActiveMutes(mutes, now),
)
export const replaceMutes = (mutes) => muteState.set(sanitizeMutes(mutes))

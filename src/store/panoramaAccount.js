import { homeIdentityState } from "@/store/homePageState"
import { continuityFingerprint } from "@/utils/continuity-fingerprint"
import { getHomeIdentityKey } from "@/utils/home-page"

// The account key of the panorama cache, as resolveAccount in readingSignalsState.js computes it:
// the continuity fingerprint of the Home identity key, remembered per key. Null while signed out.
const digestByIdentityKey = new Map()
const resolvePanoramaAccount = async () => {
  const key = getHomeIdentityKey(homeIdentityState.get())
  if (!key) {
    return null
  }
  if (!digestByIdentityKey.has(key)) {
    digestByIdentityKey.set(key, await continuityFingerprint(key))
  }
  return digestByIdentityKey.get(key)
}

export default resolvePanoramaAccount

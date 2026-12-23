import { useStore } from "@nanostores/react"

import { isNative } from "@/platform/runtime"
import { readerAddressState } from "@/store/nativeAppState"
import { settingsState } from "@/store/settingsState"
import { isDiscoverBuildEnabled } from "@/utils/discover-api"

const DISCOVER_BUILD = isDiscoverBuildEnabled()

// Discover's entry points show only in builds with Discover (VITE_DISCOVER) while the user keeps it
// on in Settings.
const useDiscoverAvailable = () => {
  const { discoverEnabled } = useStore(settingsState, { keys: ["discoverEnabled"] })
  // The phone app has it once it knows the NewsFlux address, which may be typed at any time.
  const address = useStore(readerAddressState)
  return DISCOVER_BUILD && discoverEnabled && (!isNative || address !== "")
}

export default useDiscoverAvailable

import { useStore } from "@nanostores/react"

import { hasOptionalServices, readerAddressState } from "@/store/nativeAppState"
import { settingsState } from "@/store/settingsState"
import { isDiscoverBuildEnabled } from "@/utils/discover-api"

const DISCOVER_BUILD = isDiscoverBuildEnabled()

// Discover's entry points show only in builds with Discover (VITE_DISCOVER) while the user keeps it
// on in Settings.
const useDiscoverAvailable = () => {
  const { discoverEnabled } = useStore(settingsState, { keys: ["discoverEnabled"] })
  useStore(readerAddressState)
  return DISCOVER_BUILD && discoverEnabled && hasOptionalServices()
}

export default useDiscoverAvailable

import { useStore } from "@nanostores/react"

import { settingsState } from "@/store/settingsState"
import { isDiscoverBuildEnabled } from "@/utils/discover-api"

const DISCOVER_BUILD = isDiscoverBuildEnabled()

// Discover's entry points show only in builds with Discover (VITE_DISCOVER) while the user keeps it
// on in Settings.
const useDiscoverAvailable = () => {
  const { discoverEnabled } = useStore(settingsState, { keys: ["discoverEnabled"] })
  return DISCOVER_BUILD && discoverEnabled
}

export default useDiscoverAvailable

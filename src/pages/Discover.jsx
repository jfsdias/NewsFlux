import DiscoverFollow from "@/components/Discover/DiscoverFollow"
import DiscoverPage from "@/components/Discover/DiscoverPage"

// Discover is a page at every width; without the build flag or with Discover off it goes Home.
const Discover = () => (
  <DiscoverFollow>
    {({ hiddenHosts, renderActions }) => (
      <DiscoverPage hiddenHosts={hiddenHosts} renderActions={renderActions} />
    )}
  </DiscoverFollow>
)

export default Discover

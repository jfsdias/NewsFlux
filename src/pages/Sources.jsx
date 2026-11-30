import { Navigate } from "react-router"

import SourcesPage from "@/components/Sources/SourcesPage"
import useWindowClass from "@/hooks/useWindowClass"

// Sources is a page only on compact widths. Wider layouts keep the sidebar, so a bookmarked or
// stale /sources URL leaves for Home there.
const Sources = () => {
  const { isCompact } = useWindowClass()

  return isCompact ? <SourcesPage /> : <Navigate replace to="/" />
}

export default Sources

import { Navigate, useLocation } from "react-router"

/**
 * Catch up was first called Morning Edition, at /morning. Old links and bookmarks keep working:
 * they move to /catch-up in place (no extra history entry), keeping the rest of the path, the
 * query and the hash.
 */
const CatchUpRedirect = () => {
  const { hash, pathname, search } = useLocation()
  return (
    <Navigate
      replace
      to={{ pathname: pathname.replace(/^\/morning(?=\/|$)/u, "/catch-up"), search, hash }}
    />
  )
}

export default CatchUpRedirect

import { useEffect } from "react"
import { useLocation, useNavigate } from "react-router"

import { setSharedFeedUrl } from "@/hooks/useModalToggle"
import sharedUrl from "@/utils/shared-url"

const SubscribeRedirect = () => {
  const { search } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    setSharedFeedUrl(sharedUrl(new URLSearchParams(search)))
    navigate("/", { replace: true })
  }, [navigate, search])
  return null
}

export default SubscribeRedirect

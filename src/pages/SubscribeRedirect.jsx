import { useEffect } from "react"
import { useLocation, useNavigate } from "react-router"

import { setSharedFeedUrl, setSharedLink } from "@/hooks/useModalToggle"
import sharedUrl from "@/utils/shared-url"

/**
 * The address a share left here. With one, the choice sheet opens (Save or Follow source); without
 * one, the blank "Add source" dialog opens, as before. The share's title travels in `title`.
 */
const SubscribeRedirect = () => {
  const { search } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const params = new URLSearchParams(search)
    const url = sharedUrl(params)
    if (url) {
      setSharedLink({ url, title: params.get("title") ?? "" })
    } else {
      setSharedFeedUrl("")
    }
    navigate("/", { replace: true })
  }, [navigate, search])
  return null
}

export default SubscribeRedirect

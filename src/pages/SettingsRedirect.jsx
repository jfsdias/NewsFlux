import { useEffect } from "react"
import { useNavigate } from "react-router"

import { setSettingsOpenRequested } from "@/hooks/useModalToggle"

/**
 * /settings: Settings is a dialog, not a page. The link goes Home (replacing itself in history, so
 * Back does not reopen it) and asks for the dialog, which opens once Home is shown.
 */
const SettingsRedirect = () => {
  const navigate = useNavigate()

  useEffect(() => {
    setSettingsOpenRequested(true)
    navigate("/", { replace: true })
  }, [navigate])

  return null
}

export default SettingsRedirect

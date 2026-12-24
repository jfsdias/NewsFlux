import { IconExclamation } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect } from "react"
import { useNavigate, useRouteError } from "react-router"

import StateNotice from "@/components/ui/StateNotice"
import { polyglotState } from "@/hooks/useLanguage"
import hideSpinner from "@/utils/loading"
import { getSafeRequestErrorDetails } from "@/utils/safe-request-error"

const ErrorPage = () => {
  const navigate = useNavigate()
  const error = useRouteError()
  const { polyglot } = useStore(polyglotState)
  const errorDetails = getSafeRequestErrorDetails(error, "route")
  const pageKey =
    !error || errorDetails.status === 404
      ? "not_found"
      : errorDetails.status === 401
        ? "authentication"
        : errorDetails.status === 403
          ? "forbidden"
          : errorDetails.status !== null && errorDetails.status >= 500
            ? "server"
            : "generic"
  const recoveryPath = pageKey === "authentication" ? "/login" : "/"
  const recoveryLabel = pageKey === "authentication" ? "error_page.sign_in" : "error_page.back_home"

  if (error) {
    console.error("Route error:", errorDetails)
  }

  useEffect(() => {
    hideSpinner()
  }, [])

  return (
    <div id="error-page" style={{ top: "15%", position: "relative" }}>
      <StateNotice
        problem
        body={polyglot?.t(`error_page.${pageKey}_description`) ?? "Return home and try again."}
        icon={<IconExclamation />}
        title={polyglot?.t(`error_page.${pageKey}_title`) ?? "Page could not be opened"}
        titleAs="h1"
        actions={[
          {
            label: polyglot?.t(recoveryLabel) ?? "Back to Home",
            onClick: () => navigate(recoveryPath),
          },
        ]}
      />
    </div>
  )
}

export default ErrorPage

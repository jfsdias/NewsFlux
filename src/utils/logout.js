import { Modal, Notification } from "@arco-design/web-react"
import { IconInfoCircleFill } from "@arco-design/web-react/icon"
import { createElement } from "react"

import { confirmDialogProps, destructiveConfirmButtonProps } from "@/utils/confirm-dialog"
import { logoutSession } from "@/utils/session"

/**
 * @param {{
 *   navigate: import("react-router").NavigateFunction,
 *   onBeforeNavigate?: () => void,
 *   polyglot: any,
 *   notify?: boolean,
 *   replace?: boolean,
 *   state?: unknown,
 * }} options
 */
export const performLogout = async ({
  navigate,
  onBeforeNavigate,
  polyglot,
  notify = true,
  replace = false,
  state,
}) => {
  await logoutSession()
  onBeforeNavigate?.()
  navigate("/login", replace || state ? { replace, state } : undefined)
  if (notify && polyglot) {
    Notification.success({
      content: "",
      title: polyglot.t("sidebar.logout_success"),
    })
  }
}

/**
 * @param {{
 *   navigate: import("react-router").NavigateFunction,
 *   onBeforeNavigate?: () => void,
 *   polyglot: any,
 * }} options
 */
export const confirmLogout = ({ navigate, onBeforeNavigate, polyglot }) => {
  Modal.confirm({
    ...confirmDialogProps,
    cancelText: polyglot.t("search.cancel"),
    content: createElement("p", null, polyglot.t("sidebar.logout_description")),
    icon: createElement(IconInfoCircleFill, { "aria-hidden": true }),
    okButtonProps: { ...destructiveConfirmButtonProps, status: "danger" },
    okText: polyglot.t("sidebar.logout"),
    title: polyglot.t("sidebar.logout_confirm"),
    onOk: () => performLogout({ navigate, onBeforeNavigate, polyglot }),
  })
}

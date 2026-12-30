import { Button, Popconfirm } from "@arco-design/web-react"
import { IconCheck } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import { polyglotState } from "@/hooks/useLanguage"
import { settingsState } from "@/store/settingsState"

/**
 * Mark all as read in the control rail, with its question beside it. With nothing to mark
 * (`unavailable`) it is dim and keeps its place and the focus, as the phone header's does.
 */
const MarkAllReadButton = ({ docked, hidden, loading, unavailable, onConfirm }) => {
  const { polyglot } = useStore(polyglotState)
  const { skipMarkAllReadConfirmation } = useStore(settingsState, {
    keys: ["skipMarkAllReadConfirmation"],
  })
  const [confirmVisible, setConfirmVisible] = useState(false)
  const canAsk = !unavailable && (!hidden || confirmVisible)
  const isAsking = confirmVisible && canAsk
  if (confirmVisible && !canAsk) {
    // Forgotten, not only covered: the question must not come back by itself with the list.
    setConfirmVisible(false)
  }
  const label = polyglot.t("article_list.mark_all_as_read_tooltip")
  const button = (
    <CustomTooltip mini content={label}>
      {/* Hidden, not gone: it gives the focus away before it leaves the screen. */}
      <span className="footer-button-slot" hidden={hidden && !isAsking}>
        <Button
          aria-busy={loading}
          aria-disabled={unavailable || undefined}
          aria-expanded={skipMarkAllReadConfirmation ? undefined : isAsking}
          aria-label={label}
          className="mark-all-read-action nf-glass-control list-rail-button"
          icon={<IconCheck aria-hidden="true" />}
          loading={loading}
          shape="circle"
          onClick={skipMarkAllReadConfirmation && !unavailable ? onConfirm : undefined}
        />
      </span>
    </CustomTooltip>
  )
  if (skipMarkAllReadConfirmation) {
    return button
  }

  return (
    <Popconfirm
      autoFocus
      focusLock
      cancelText={polyglot.t("search.cancel")}
      className="mark-all-read-popconfirm"
      disabled={unavailable}
      okText={polyglot.t("sidebar.context_menu.mark_all_as_read")}
      popupVisible={isAsking}
      position={docked ? "left" : undefined}
      title={polyglot.t("article_list.mark_all_as_read_confirm")}
      triggerProps={{
        boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
      }}
      onOk={onConfirm}
      onVisibleChange={setConfirmVisible}
    >
      {button}
    </Popconfirm>
  )
}

export default MarkAllReadButton

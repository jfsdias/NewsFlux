import { Button, Popconfirm } from "@arco-design/web-react"
import { IconCheck } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useRef, useState } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import RailActionCell from "@/components/ui/RailActionCell"
import { polyglotState } from "@/hooks/useLanguage"
import { settingsState } from "@/store/settingsState"
import { spokenName } from "@/utils/rail-cell"

const MARGIN = 8
const WIDEST = 350

/** The room under the button for its question, up to its right edge: only the list's own page. */
const getRoomInPage = (/** @type {HTMLElement | null} */ slot) => {
  const page = slot?.closest(".entry-col")
  return slot && page
    ? Math.floor(slot.getBoundingClientRect().right - page.getBoundingClientRect().left) - MARGIN
    : WIDEST
}

/**
 * Mark all as read, in the control rail or (`docked`) in the bar of the filters beside a story, with
 * its question over or under it. With nothing to mark (`unavailable`) it is dim and keeps its place
 * and the focus, as the phone header's does.
 */
const MarkAllReadButton = ({ docked, hidden, loading, unavailable, onConfirm }) => {
  const { polyglot } = useStore(polyglotState)
  const { skipMarkAllReadConfirmation } = useStore(settingsState, {
    keys: ["skipMarkAllReadConfirmation"],
  })
  const [confirmVisible, setConfirmVisible] = useState(false)
  const slotRef = useRef(/** @type {HTMLSpanElement | null} */ (null))
  const [room, setRoom] = useState(WIDEST)
  const askOrClose = (/** @type {boolean} */ isVisible) => {
    if (isVisible) {
      setRoom(getRoomInPage(slotRef.current))
    }
    setConfirmVisible(isVisible)
  }
  const canAsk = !unavailable && (!hidden || confirmVisible)
  const isAsking = confirmVisible && canAsk
  if (confirmVisible && !canAsk) {
    // Forgotten, not only covered: the question must not come back by itself with the list.
    setConfirmVisible(false)
  }
  const label = polyglot.t("article_list.mark_all_as_read_tooltip")
  const word = docked ? null : polyglot.t("article_list.rail.mark-all")
  const isHidden = hidden && !isAsking
  const button = (
    <CustomTooltip mini content={label}>
      {/* Hidden, not gone: it gives the focus away before it leaves the screen. */}
      <span ref={slotRef} className="footer-button-slot" hidden={isHidden}>
        <Button
          aria-busy={loading}
          aria-disabled={unavailable || undefined}
          aria-expanded={skipMarkAllReadConfirmation ? undefined : isAsking}
          aria-label={spokenName(label, word)}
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
    return (
      <RailActionCell hidden={isHidden} word={word}>
        {button}
      </RailActionCell>
    )
  }

  return (
    <RailActionCell hidden={isHidden} word={word}>
      <Popconfirm
        autoFocus
        focusLock
        cancelText={polyglot.t("search.cancel")}
        className="mark-all-read-popconfirm"
        disabled={unavailable}
        okText={polyglot.t("sidebar.context_menu.mark_all_as_read")}
        popupVisible={isAsking}
        position={docked ? "br" : "tr"}
        style={docked ? { maxWidth: Math.min(WIDEST, room) } : undefined}
        title={polyglot.t("article_list.mark_all_as_read_confirm")}
        triggerProps={{
          boundaryDistance: { bottom: MARGIN, left: MARGIN, right: MARGIN, top: MARGIN },
        }}
        onOk={onConfirm}
        onVisibleChange={askOrClose}
      >
        {button}
      </Popconfirm>
    </RailActionCell>
  )
}

export default MarkAllReadButton

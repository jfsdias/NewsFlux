import { IconUndo } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useId, useRef } from "react"

import CustomTooltip from "./CustomTooltip"

import { polyglotState } from "@/hooks/useLanguage"
import { dismissUndoNotice, registerUndoSlot, undoNoticeState } from "@/utils/undo-notice"

import "./UndoSlot.css"

/**
 * A fixed place for the Undo offer in a list's or Home's own chrome — never over a story
 * (DESIGN.md §5.3, docs/design/LIST_ACTION_HIERARCHY.md "Banner row"). The slot registers itself
 * with the undo-notice store (with no slot mounted, the notice falls back to the Arco snackbar),
 * always announces the message through a visually hidden role="status" element, and, while a
 * notice is pending, renders the Undo button whose description is that message.
 *
 * Two looks: `pill` (icon + "Undo", the phone list header's second row) and `round` (icon only,
 * tooltip like its neighbours, the control rail and Home's header).
 */
const UndoSlot = ({ className, look = "round", plain = false }) => {
  const notice = useStore(undoNoticeState)
  const { polyglot } = useStore(polyglotState)
  const statusId = useId()

  const statusRef = useRef(null)

  useEffect(() => registerUndoSlot(() => statusRef.current), [])

  const label = polyglot.t("actions.undo")
  const button = notice ? (
    <button
      aria-describedby={statusId}
      aria-label={label}
      type="button"
      className={classNames("nf-undo-slot", `nf-undo-slot-${look}`, className, {
        "nf-undo-slot-plain": plain,
      })}
      onClick={() => {
        notice.onUndo?.()
        dismissUndoNotice(notice.id)
      }}
    >
      <IconUndo aria-hidden="true" />
      {look === "pill" && <span className="nf-undo-slot-label">{label}</span>}
    </button>
  ) : null

  return (
    <>
      <span
        ref={statusRef}
        className="a11y-visually-hidden nf-undo-status"
        id={statusId}
        role="status"
      >
        {notice ? (
          <>
            <span>{notice.message}</span>
            {notice.detail ? <span> {notice.detail}</span> : null}
          </>
        ) : null}
      </span>
      {look === "round" && button ? (
        <CustomTooltip mini content={label}>
          {button}
        </CustomTooltip>
      ) : (
        button
      )}
    </>
  )
}

export default UndoSlot

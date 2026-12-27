import { IconUndo } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useId, useRef } from "react"

import CustomTooltip from "./CustomTooltip"

import { polyglotState } from "@/hooks/useLanguage"
import { registerUndoSlot, undoNoticeState } from "@/utils/undo-notice"

import "./UndoSlot.css"

/**
 * A fixed place for Undo in a list's or Home's own chrome, never over a story (DESIGN.md §5.3). It
 * registers with the undo-notice store and announces the offer in a hidden role="status" element,
 * which also describes the button. A `permanent` slot (lists) keeps the button, `aria-disabled` when
 * there is nothing to undo, and shows resting offers; Home's shows fresh ones only. The `pill` look
 * (icon and word) and the `round` look are the same button, so focus survives the change.
 */
const UndoSlot = ({ className, look = "round", plain = false, permanent = false }) => {
  const offer = useStore(undoNoticeState)
  const notice = permanent || !offer?.atRest ? offer : null
  const { polyglot } = useStore(polyglotState)
  const statusId = useId()

  const statusRef = useRef(null)

  useEffect(() => registerUndoSlot(() => statusRef.current), [])

  const label = polyglot.t("actions.undo")
  const button =
    permanent || notice ? (
      <button
        aria-describedby={notice ? statusId : undefined}
        aria-disabled={!notice}
        aria-label={label}
        type="button"
        className={classNames("nf-undo-slot", `nf-undo-slot-${look}`, className, {
          "nf-undo-slot-plain": plain,
          "nf-glass-control": !plain,
        })}
        onClick={notice?.onUndo}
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
      {button ? (
        <CustomTooltip mini content={label} disabled={look === "pill"}>
          {button}
        </CustomTooltip>
      ) : (
        button
      )}
    </>
  )
}

export default UndoSlot

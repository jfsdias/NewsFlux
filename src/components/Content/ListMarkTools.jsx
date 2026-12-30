import { useStore } from "@nanostores/react"
import { useState } from "react"
import { createPortal } from "react-dom"

import MarkAllReadButton from "./MarkAllReadButton"

import UndoSlot from "@/components/ui/UndoSlot"
import useListActionHost from "@/hooks/useListActionHost"
import { contentState } from "@/store/contentState"
import { unreadTotalState } from "@/store/dataState"
import { listRailButtonsState } from "@/store/settingsState"
import { resolveListRailVisibleButtons } from "@/utils/list-rail-buttons"

/**
 * Mark all as read and Undo: the last buttons of the control rail or, beside a story on an open
 * book, of the bar of the filters. The marking itself is FooterPanel's, which stays in the rail.
 *
 * @param {object} props
 * @param {boolean} props.docked
 * @param {HTMLElement | null} props.dockTarget Their place in the bar of the filters.
 * @param {{ isRunning: boolean, isUnavailable: boolean, run: () => void } | null} props.markAll
 * @param {boolean} props.showRailUndo
 * @param {string} props.source
 */
const ListMarkTools = ({ docked, dockTarget, markAll, showRailUndo, source }) => {
  const { entries, total } = useStore(contentState, { keys: ["entries", "total"] })
  const unreadTotal = useStore(unreadTotalState)
  const isInRail = resolveListRailVisibleButtons(useStore(listRailButtonsState)).includes(
    "mark-all",
  )
  const [railTarget, setRailTarget] = useState(/** @type {HTMLElement | null} */ (null))
  const host = useListActionHost(docked ? dockTarget : railTarget, () =>
    railTarget
      ?.closest(".list-control-rail")
      ?.querySelector(".list-options-trigger, button:not(:disabled)"),
  )
  const hasNothingToMark =
    (entries.length >= total || unreadTotal === 0) &&
    !entries.some(({ status }) => status === "unread")

  return (
    <>
      <span ref={setRailTarget} className="list-rail-mark-tools" />
      {createPortal(
        <>
          <MarkAllReadButton
            docked={docked}
            hidden={source === "history" || (!docked && !isInRail)}
            loading={Boolean(markAll?.isRunning)}
            unavailable={!markAll || markAll.isUnavailable || (docked && hasNothingToMark)}
            onConfirm={markAll?.run}
          />
          {(docked || showRailUndo) && <UndoSlot permanent />}
        </>,
        host,
      )}
    </>
  )
}

export default ListMarkTools

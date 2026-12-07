import { Button, Message } from "@arco-design/web-react"
import { IconEyeInvisible } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import MuteList from "./MuteList"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"
import { mutedProjectionState } from "@/store/contentState"
import { muteClockState, muteState, pruneExpiredMutes, unmute } from "@/store/muteState"
import { getNextMuteExpiry, MUTE_KINDS } from "@/utils/mutes"

import "./Mutes.css"

const MAX_LISTED_TITLES = 5
// Browsers clamp very long timers; this only needs to wake up for the next expiry.
const MAX_TIMER_MS = 2 ** 30

// Cleans up expired mutes the moment they expire, which also recomputes the filtered list.
const useExpirySweep = (mutes) => {
  useEffect(() => {
    // Expired mutes may still be in storage from an earlier session.
    pruneExpiredMutes()
    const nextExpiry = getNextMuteExpiry(mutes, muteClockState.get())
    if (nextExpiry === null) {
      return
    }
    const timer = globalThis.setTimeout(
      pruneExpiredMutes,
      Math.min(Math.max(nextExpiry - Date.now(), 0) + 50, MAX_TIMER_MS),
    )
    // A sleeping device can overshoot the timer: check again when the page is shown.
    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        pruneExpiredMutes()
      }
    }
    document.addEventListener("visibilitychange", handleVisible)
    return () => {
      globalThis.clearTimeout(timer)
      document.removeEventListener("visibilitychange", handleVisible)
    }
  }, [mutes])
}

// "N hidden by mutes" strip. Tapping it lists the mutes that hid articles here, each with Unmute.
const MutedNotice = () => {
  const { polyglot } = useStore(polyglotState)
  const mutes = useStore(muteState)
  const now = useStore(muteClockState)
  const { hidden } = useStore(mutedProjectionState)
  const [open, setOpen] = useState(false)
  useExpirySweep(mutes)

  const hiddenCounts = {}
  for (const { muteIds } of hidden) {
    for (const id of muteIds) {
      hiddenCounts[id] = (hiddenCounts[id] ?? 0) + 1
    }
  }
  const responsible = mutes.filter((mute) => hiddenCounts[mute.id] > 0)

  if (hidden.length === 0 && !open) {
    return null
  }

  const handleUnmute = (mute) => {
    unmute(mute.id)
    Message.info(
      polyglot.t("mutes.removed", {
        name:
          mute.kind === MUTE_KINDS.WORD
            ? mute.term
            : mute.title || polyglot.t("mutes.source_unknown"),
      }),
    )
  }

  return (
    <>
      <div className="muted-notice">
        <IconEyeInvisible aria-hidden="true" className="muted-notice__icon" />
        <span className="muted-notice__text" role="status">
          {polyglot.t("mutes.hidden_notice", { smart_count: hidden.length })}
        </span>
        <Button
          className="muted-notice__action"
          size="small"
          type="text"
          onClick={() => setOpen(true)}
        >
          {polyglot.t("mutes.hidden_notice_action")}
        </Button>
      </div>
      <AccessibleModal
        unmountOnExit
        className="modal-style mute-dialog"
        footer={null}
        title={polyglot.t("mutes.hidden_dialog_title")}
        visible={open}
        closeLabel={polyglot.t("actions.close_dialog", {
          name: polyglot.t("mutes.hidden_dialog_title"),
        })}
        onCancel={() => setOpen(false)}
      >
        <p className="mute-dialog__description">{polyglot.t("mutes.hidden_dialog_description")}</p>
        {responsible.length === 0 ? (
          <p className="mute-dialog__description">{polyglot.t("mutes.empty")}</p>
        ) : (
          <>
            <MuteList
              hiddenCounts={hiddenCounts}
              label={polyglot.t("mutes.active_title")}
              mutes={responsible}
              now={now}
              onUnmute={handleUnmute}
            />
            <h3 className="mute-dialog__subtitle">{polyglot.t("mutes.hidden_titles")}</h3>
            <ul className="mute-dialog__titles">
              {hidden.slice(0, MAX_LISTED_TITLES).map(({ entry }) => (
                <li key={entry.id}>{entry.title}</li>
              ))}
            </ul>
          </>
        )}
      </AccessibleModal>
    </>
  )
}

export default MutedNotice

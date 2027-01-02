import { IconClose } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router"

import ReaderActionSheet from "@/components/Article/ReaderActionSheet"
import { polyglotState } from "@/hooks/useLanguage"
import { callNative } from "@/platform/bridge"
import { removeFromListenQueue } from "@/platform/listen-queue"
import { nativeSpeechState } from "@/store/nativeAppState"

import "./ListenQueueSheet.css"

/** The rows, mounted while the sheet is open: it asks the phone for the queue only then. */
const QueueRows = ({ onClose }) => {
  const { polyglot } = useStore(polyglotState)
  const state = useStore(nativeSpeechState)
  const navigate = useNavigate()
  const [rows, setRows] = useState(
    /** @type {Array<{ entryId: number, title: string, source: string }>} */ ([]),
  )
  const refresh = useCallback(() => {
    void callNative("speechQueue").then((result) =>
      setRows(Array.isArray(result?.queue) ? result.queue : []),
    )
  }, [])
  useEffect(() => {
    // Asked again when the queue or the story being read changes, not only on opening.
    refresh()
  }, [refresh, state.itemCount, state.entryId])
  const t = (key, options) => polyglot.t(`listen.${key}`, options)
  const goTo = (row, index) => {
    if (Number(row.entryId) === state.entryId) {
      // The story being read: open it, like the title of the bar with one story.
      onClose()
      navigate(`/entry/${row.entryId}`)
      return
    }
    if (index !== state.itemIndex) {
      void callNative("speechSkip", { items: index - state.itemIndex })
    }
    onClose()
  }
  return (
    <div className="listen-queue" data-testid="listen-queue">
      {rows.map((row, index) => {
        const current = Number(row.entryId) === state.entryId
        return (
          <div
            key={row.entryId}
            className={`listen-queue-row${current ? " listen-queue-row--current" : ""}`}
          >
            <button
              aria-current={current ? "true" : undefined}
              className="listen-queue-row__main"
              data-testid={`listen-queue-row-${row.entryId}`}
              type="button"
              onClick={() => goTo(row, index)}
            >
              <span className="listen-queue-row__title">{row.title}</span>
              <span className="listen-queue-row__meta">
                {row.source}
                {current && <span className="listen-queue-row__now">{t("now_playing")}</span>}
              </span>
            </button>
            {!current && (
              <button
                aria-label={t("remove_story", { title: row.title })}
                className="listen-queue-row__remove"
                data-testid={`listen-queue-remove-${row.entryId}`}
                type="button"
                onClick={() => {
                  void removeFromListenQueue(row.entryId).then(refresh)
                }}
              >
                <IconClose aria-hidden="true" />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

/**
 * The player's queue, opened from the title of the Listen bar: the story being read is marked,
 * each of the others has "Remove". A tap on the story being read opens that story, like the
 * title of the bar with one story; a tap on another row goes on to it. It opens in the pane of
 * the bar that called it (listPane).
 */
const ListenQueueSheet = ({ onClose, visible }) => {
  const { polyglot } = useStore(polyglotState)
  const title = polyglot.t("listen.queue_title")
  return (
    <ReaderActionSheet
      listPane
      closeLabel={polyglot.t("reader_chrome.close")}
      // With one story left the title is a link, not the button that opened the sheet.
      fallbackFocusSelector=".listen-bar__title"
      label={title}
      title={title}
      visible={visible}
      onClose={onClose}
    >
      <QueueRows onClose={onClose} />
    </ReaderActionSheet>
  )
}

export default ListenQueueSheet

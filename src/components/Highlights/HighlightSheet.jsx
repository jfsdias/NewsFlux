import { Button, Input, Message } from "@arco-design/web-react"
import { IconCopy, IconDelete, IconLocation, IconShareExternal } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { cloneElement, useCallback, useEffect, useId, useRef, useState } from "react"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"
import { useReaderThemeAttribute } from "@/hooks/useReaderSurface"
import { canShareLinks, shareLink } from "@/platform/bridge"
import { removeHighlight, restoreHighlight, saveHighlightNote } from "@/store/highlightsState"
import { formatHighlightShare, MAX_NOTE_LENGTH } from "@/utils/highlights"
import { copyTextToClipboard } from "@/utils/reader-action-bar"
import { showUndoNotice } from "@/utils/undo-notice"

import "@/components/Article/ReaderTextSheet.css"
import "./Highlights.css"

const SAVE_AFTER_MS = 400
const UNDO_DURATION_MS = 6000

const offerUndo = (highlight, polyglot) =>
  showUndoNotice({
    id: `highlight-undo-${highlight.id}`,
    message: polyglot.t(highlight.note ? "highlights.deleted_with_note" : "highlights.deleted"),
    duration: UNDO_DURATION_MS,
    undoLabel: polyglot.t("actions.undo"),
    onUndo: () => {
      if (restoreHighlight(highlight) !== "saved") {
        Message.error(polyglot.t("highlights.save_failed"))
      }
    },
  })

/**
 * One highlight: the words, the note (written as it is typed) and what can be done with them. The
 * caller mounts it to open it and takes it away in `onClosed`.
 *
 * @param {{
 *   highlight: import("@/utils/highlights").Highlight,
 *   inReader?: boolean,
 *   writing?: boolean,
 *   onClosed: () => void,
 *   onShowInStory?: () => void,
 * }} props `writing` starts in the note.
 */
const HighlightSheet = ({
  highlight: opened,
  inReader = false,
  onClosed,
  onShowInStory,
  writing = false,
}) => {
  const { polyglot } = useStore(polyglotState)
  const readerTheme = useReaderThemeAttribute()
  const noteId = useId()
  // The highlight as it was opened: the text being written must not change under the reader.
  const [highlight] = useState(opened)
  const [note, setNote] = useState(highlight.note)
  const [problem, setProblem] = useState(/** @type {"full" | "failed" | null} */ (null))
  const [visible, setVisible] = useState(true)
  const noteRef = useRef(highlight.note)
  const savedRef = useRef(highlight.note)
  const deletedRef = useRef(false)
  const timerRef = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined))

  const save = useCallback(() => {
    clearTimeout(timerRef.current)
    if (deletedRef.current || noteRef.current === savedRef.current) {
      return true
    }
    const status = saveHighlightNote(highlight.id, noteRef.current)
    if (status !== "saved") {
      setProblem(status)
      return false
    }
    savedRef.current = noteRef.current
    setProblem(null)
    return true
  }, [highlight.id])

  // Leaving the app, or the page under the sheet, in the middle of a sentence.
  useEffect(() => {
    document.addEventListener("visibilitychange", save)
    return () => {
      document.removeEventListener("visibilitychange", save)
      save()
    }
  }, [save])

  const write = (value) => {
    noteRef.current = value
    setNote(value)
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(save, SAVE_AFTER_MS)
  }

  // A note that could not be written keeps the sheet open once, so its text can be copied.
  const close = () => {
    if (save() || problem) {
      setVisible(false)
    }
  }

  const text = formatHighlightShare(highlight)
  const copy = async () => {
    if (await copyTextToClipboard(text)) {
      Message.success(polyglot.t("highlights.copied"))
    } else {
      Message.error(polyglot.t("actions.copy_failed"))
    }
  }
  const share = async () => {
    try {
      await shareLink({ title: highlight.title, text })
    } catch (error) {
      console.error("Error sharing a highlight:", error)
      await copy()
    }
  }
  const remove = () => {
    save()
    const removed = removeHighlight(highlight.id)
    if (!removed) {
      setProblem("failed")
      return
    }
    deletedRef.current = true
    offerUndo(removed, polyglot)
    setVisible(false)
  }
  const showInStory = () => {
    if (save()) {
      setVisible(false)
      onShowInStory?.()
    }
  }

  const title = polyglot.t("highlights.one")
  return (
    <AccessibleModal
      maskClosable
      unmountOnExit
      afterClose={onClosed}
      className="reader-sheet highlight-sheet"
      closeLabel={polyglot.t("reader_chrome.close")}
      dialogLabel={title}
      footer={null}
      visible={visible}
      wrapClassName="reader-sheet-wrap"
      modalRender={(modal) =>
        inReader ? cloneElement(modal, { "data-reader-theme": readerTheme }) : modal
      }
      title={
        <span
          className="highlight-sheet__title"
          data-autofocus={writing ? undefined : true}
          tabIndex={-1}
        >
          {title}
        </span>
      }
      onCancel={close}
    >
      <blockquote className="highlight-sheet__quote">{highlight.quote}</blockquote>
      <label className="highlight-sheet__label" htmlFor={noteId}>
        {polyglot.t("highlights.note_label")}
      </label>
      <Input.TextArea
        autoSize={{ minRows: 3, maxRows: 8 }}
        className="highlight-sheet__note"
        data-autofocus={writing || undefined}
        id={noteId}
        maxLength={MAX_NOTE_LENGTH}
        placeholder={polyglot.t("highlights.note_placeholder")}
        value={note}
        onChange={write}
      />
      {problem && (
        <p className="highlight-sheet__problem" role="alert">
          {polyglot.t(problem === "full" ? "highlights.full" : "highlights.note_failed")}
        </p>
      )}
      <div className="highlight-sheet__actions">
        {onShowInStory && (
          <button className="highlight-sheet__action" type="button" onClick={showInStory}>
            <IconLocation aria-hidden="true" />
            {polyglot.t("highlights.show_in_story")}
          </button>
        )}
        <button className="highlight-sheet__action" type="button" onClick={copy}>
          <IconCopy aria-hidden="true" />
          {polyglot.t("highlights.copy")}
        </button>
        {canShareLinks() && (
          <button className="highlight-sheet__action" type="button" onClick={share}>
            <IconShareExternal aria-hidden="true" />
            {polyglot.t("highlights.share")}
          </button>
        )}
        <button
          className="highlight-sheet__action highlight-sheet__action--delete"
          type="button"
          onClick={remove}
        >
          <IconDelete aria-hidden="true" />
          {polyglot.t("highlights.delete")}
        </button>
      </div>
      <Button long className="highlight-sheet__done" type="primary" onClick={close}>
        {polyglot.t("highlights.done")}
      </Button>
    </AccessibleModal>
  )
}

export default HighlightSheet

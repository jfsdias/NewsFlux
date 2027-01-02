import {
  IconClose,
  IconPause,
  IconPlayArrow,
  IconSkipNext,
  IconSkipPrevious,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useState } from "react"
import { Link } from "react-router"

import ListenQueueSheet from "./ListenQueueSheet"

import { polyglotState } from "@/hooks/useLanguage"
import { callNative } from "@/platform/bridge"
import { canListenQueue } from "@/platform/listen-queue"
import { contentState } from "@/store/contentState"
import { nativeSpeechState } from "@/store/nativeAppState"

import "@/components/Article/ReaderSpeechPlayer.css"
import "./ListenBar.css"

const skipItems = (items) => void callNative("speechSkip", { items })
const RATES = [1, 1.25, 1.5, 2, 0.75]

/**
 * The phone app's player while it reads something other than the open article: the Essentials one
 * after the other, or an article the reader left. It rides above the bottom bar, like the reader's
 * own player, and the story's title opens it. The phone's lock screen has the same controls.
 */
const ListenBar = () => {
  const state = useStore(nativeSpeechState)
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })
  if (state.status === "idle" || state.entryId === null || state.entryId === activeContent?.id) {
    return null
  }
  // The body is mounted only while the bar shows: the queue sheet's open state lives in it, so
  // the sheet does not come back by itself when the bar appears again later.
  return <ListenBarBody activeContent={activeContent} state={state} />
}

const ListenBarBody = ({ activeContent, state }) => {
  const { polyglot } = useStore(polyglotState)
  const [queueOpen, setQueueOpen] = useState(false)
  // With more than one story in the queue, the title opens the queue; with one, it goes to the
  // story, as it does today.
  const titleOpensQueue = state.itemCount > 1 && canListenQueue()
  const t = (key, options) => polyglot.t(`listen.${key}`, options)
  const isPlaying = state.status === "playing"
  const nextRate = RATES[(RATES.indexOf(state.rate) + 1) % RATES.length]
  const button = (label, Icon, onClick, className = "") => (
    <button
      aria-label={label}
      className={`reader-speech__button ${className}`}
      type="button"
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </button>
  )
  return (
    <section
      aria-label={t("player")}
      className={`reader-speech listen-bar${activeContent ? "" : " reader-speech--above-bar"}`}
      data-testid="listen-bar"
    >
      {state.title &&
        (titleOpensQueue ? (
          <button
            aria-haspopup="dialog"
            className="listen-bar__title"
            data-testid="listen-bar-title"
            type="button"
            onClick={() => setQueueOpen(true)}
          >
            {state.title}
          </button>
        ) : (
          <Link className="listen-bar__title" to={`/entry/${state.entryId}`}>
            {state.title}
          </Link>
        ))}
      <div className="listen-bar__controls">
        {state.itemCount > 1 && button(t("previous"), IconSkipPrevious, () => skipItems(-1))}
        {button(
          t(isPlaying ? "pause" : "resume"),
          isPlaying ? IconPause : IconPlayArrow,
          () => void callNative(isPlaying ? "speechPause" : "speechResume"),
          "reader-speech__button--primary",
        )}
        {state.itemCount > 1 && button(t("next"), IconSkipNext, () => skipItems(1))}
        {state.itemCount > 1 && (
          <span aria-live="polite" className="reader-speech__position" role="status">
            {t("position", { current: state.itemIndex + 1, total: state.itemCount })}
          </span>
        )}
        <button
          aria-label={t("speed", { rate: state.rate })}
          className="reader-speech__button listen-bar__rate"
          type="button"
          onClick={() => void callNative("speechSetRate", { rate: nextRate })}
        >
          {state.rate}×
        </button>
        {button(t("stop"), IconClose, () => void callNative("speechStop"))}
      </div>
      {/* Always here, so that the focus comes back to the title when it closes. */}
      <ListenQueueSheet visible={queueOpen} onClose={() => setQueueOpen(false)} />
    </section>
  )
}

export default ListenBar

import {
  IconClose,
  IconPause,
  IconPlayArrow,
  IconSkipNext,
  IconSkipPrevious,
} from "@arco-design/web-react/icon"
import classNames from "classnames"
import { memo } from "react"
import { createPortal } from "react-dom"

import "./ReaderSpeechPlayer.css"

/**
 * Mini player for "Listen". Floats just above the compact bottom action bar (or the bottom edge
 * when there is none, or when the bar has scrolled away) so neither is covered. Every control is a
 * 44px target; the readout is the only text and is announced politely.
 *
 * @param {{ aboveBar: boolean, labels: Record<string, string>, onNext: () => void, onPrevious: () => void, onStop: () => void, onTogglePause: () => void, paused: boolean, position: string }} props
 */
const ReaderSpeechPlayer = ({
  aboveBar,
  labels,
  onNext,
  onPrevious,
  onStop,
  onTogglePause,
  paused,
  position,
}) =>
  createPortal(
    <section
      aria-label={labels.player}
      className={classNames("reader-speech", { "reader-speech--above-bar": aboveBar })}
      data-testid="reader-speech-player"
    >
      <button
        aria-label={labels.previous}
        className="reader-speech__button"
        type="button"
        onClick={onPrevious}
      >
        <IconSkipPrevious aria-hidden="true" />
      </button>
      <button
        aria-label={paused ? labels.resume : labels.pause}
        className="reader-speech__button reader-speech__button--primary"
        data-action="toggle-speech"
        type="button"
        onClick={onTogglePause}
      >
        {paused ? <IconPlayArrow aria-hidden="true" /> : <IconPause aria-hidden="true" />}
      </button>
      <button
        aria-label={labels.next}
        className="reader-speech__button"
        type="button"
        onClick={onNext}
      >
        <IconSkipNext aria-hidden="true" />
      </button>
      <span aria-live="polite" className="reader-speech__position" role="status">
        {position}
      </span>
      <button
        aria-label={labels.stop}
        className="reader-speech__button"
        data-action="stop-speech"
        type="button"
        onClick={onStop}
      >
        <IconClose aria-hidden="true" />
      </button>
    </section>,
    document.body,
  )

export default memo(ReaderSpeechPlayer)

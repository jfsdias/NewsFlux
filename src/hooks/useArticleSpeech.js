import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useRef, useState } from "react"

import useScreenWakeLock from "@/hooks/useScreenWakeLock"
import { callNative } from "@/platform/bridge"
import { isNative } from "@/platform/runtime"
import { contentState } from "@/store/contentState"
import { nativeSpeechState } from "@/store/nativeAppState"
import {
  buildSpeechQueue,
  findQueueIndexForBlock,
  isSpeechSupported,
  selectSpeechVoice,
} from "@/utils/article-speech"
import { readableBlocks, toSpeechItem } from "@/utils/speech-items"

export const SPEECH_STATUS = { IDLE: "idle", PAUSED: "paused", PLAYING: "playing" }

// Only the article itself can tell its language; the page's own `lang` is the UI language.
const detectLang = (body) =>
  body.getAttribute("lang") || body.querySelector("[lang]")?.getAttribute("lang") || ""

const cancelSpeech = (session) => {
  session.token += 1
  if (isSpeechSupported()) {
    globalThis.speechSynthesis.cancel()
  }
}

/**
 * Speaks the chunk at `index` and chains to the next one when it ends. A new token invalidates the
 * callbacks of whatever was speaking before (cancel() makes browsers fire end/error for it).
 */
function speakAt(session, index, { onChunk, onStop }) {
  const item = session.queue[index]
  if (!item) {
    cancelSpeech(session)
    onStop()
    return
  }
  session.token += 1
  const { token } = session
  const synth = globalThis.speechSynthesis
  // A pending utterance would otherwise queue behind the old one (and stalls iOS).
  synth.cancel()
  const utterance = new globalThis.SpeechSynthesisUtterance(item.text)
  const voice = selectSpeechVoice(synth.getVoices?.() ?? [], session.lang)
  if (voice) {
    utterance.voice = voice
    utterance.lang = voice.lang
  } else if (session.lang) {
    utterance.lang = session.lang
  }
  utterance.addEventListener("end", () => {
    if (token === session.token) {
      speakAt(session, index + 1, { onChunk, onStop })
    }
  })
  utterance.addEventListener("error", (event) => {
    // Our own cancel() reports "canceled"/"interrupted"; anything else ends the session.
    if (token === session.token && event.error !== "canceled" && event.error !== "interrupted") {
      cancelSpeech(session)
      onStop()
    }
  })
  session.index = index
  onChunk(item.block)
  synth.speak(utterance)
}

/**
 * Reads the open article aloud with the Web Speech API.
 *
 * `start` must run inside a user gesture (iOS refuses to speak otherwise). Pausing cancels the
 * current utterance and resumes from the start of its chunk, which is more dependable than
 * `speechSynthesis.pause()` across Safari and Chrome. Speech stops when the article changes, the
 * reader closes or the page is hidden.
 *
 * @param {{ articleId: string|number|undefined, content?: string, scrollRef: import("react").RefObject, title?: string }} params
 */
function useWebArticleSpeech({ articleId, content, scrollRef, title }) {
  const [supported] = useState(() => isSpeechSupported())
  const [status, setStatus] = useState(SPEECH_STATUS.IDLE)
  const [progress, setProgress] = useState({ block: 0, blockCount: 0 })
  const sessionRef = useRef(
    /** @type {{ index: number, lang: string, queue: Array<{ text: string, block: number }>, token: number }} */ ({
      index: 0,
      lang: "",
      queue: [],
      token: 0,
    }),
  )

  const stop = useCallback(() => {
    cancelSpeech(sessionRef.current)
    setStatus(SPEECH_STATUS.IDLE)
  }, [])

  const speak = useCallback((index) => {
    speakAt(sessionRef.current, index, {
      onChunk: (block) => {
        setProgress((previous) => ({ ...previous, block }))
        setStatus(SPEECH_STATUS.PLAYING)
      },
      onStop: () => setStatus(SPEECH_STATUS.IDLE),
    })
  }, [])

  const start = useCallback(() => {
    const body = scrollRef.current?.getScrollElement?.()?.querySelector(".article-body")
    if (!body || !isSpeechSupported()) {
      return
    }
    const { blockCount, queue } = buildSpeechQueue([title ?? "", ...readableBlocks(body)])
    if (queue.length === 0) {
      return
    }
    sessionRef.current = {
      index: 0,
      lang: detectLang(body),
      queue,
      token: sessionRef.current.token,
    }
    setProgress({ block: 0, blockCount })
    speak(0)
  }, [scrollRef, speak, title])

  const togglePause = useCallback(() => {
    if (status === SPEECH_STATUS.PLAYING) {
      cancelSpeech(sessionRef.current)
      setStatus(SPEECH_STATUS.PAUSED)
    } else if (status === SPEECH_STATUS.PAUSED) {
      speak(sessionRef.current.index)
    }
  }, [speak, status])

  const skip = useCallback(
    (delta) => {
      const session = sessionRef.current
      const current = session.queue[session.index]
      if (!current) {
        return
      }
      const target = findQueueIndexForBlock(session.queue, current.block + delta)
      if (target >= 0) {
        speak(target)
      }
    },
    [speak],
  )

  // Listening stops when the page is hidden, so the screen may not switch itself off meanwhile.
  useScreenWakeLock(status === SPEECH_STATUS.PLAYING)

  // Another article (or closing the reader) ends the session, and so does new content in this
  // one (the full article fetched on demand): the queue holds the text that was on screen.
  useEffect(() => stop, [articleId, content, stop])

  useEffect(() => {
    if (!supported) {
      return
    }
    const stopWhenHidden = () => {
      if (document.visibilityState === "hidden") {
        stop()
      }
    }
    globalThis.addEventListener("pagehide", stop)
    document.addEventListener("visibilitychange", stopWhenHidden)
    return () => {
      globalThis.removeEventListener("pagehide", stop)
      document.removeEventListener("visibilitychange", stopWhenHidden)
    }
  }, [stop, supported])

  return {
    blockCount: progress.blockCount,
    block: progress.block,
    skip,
    start,
    status,
    stop,
    supported,
    togglePause,
  }
}

/**
 * The phone app's player: the system reads aloud, so it goes on with the screen locked, in other
 * apps and after leaving the article. The controls here show only while it reads this article;
 * anywhere else the Listen bar shows it (components/Listen/ListenBar.jsx).
 */
function useNativeArticleSpeech({ articleId, scrollRef }) {
  const state = useStore(nativeSpeechState)
  const isThisArticle = state.entryId !== null && state.entryId === Number(articleId)
  const status = isThisArticle ? state.status : SPEECH_STATUS.IDLE

  const start = useCallback(() => {
    const { activeContent } = contentState.get()
    const body = scrollRef.current?.getScrollElement?.()?.querySelector(".article-body")
    if (!body || !activeContent) {
      return
    }
    const item = toSpeechItem(activeContent, {
      blocks: readableBlocks(body),
      lang: detectLang(body),
    })
    if (item.chunks.length > 0) {
      void callNative("speechStart", {
        items: [item],
        itemIndex: 0,
        chunk: 0,
        rate: nativeSpeechState.get().rate,
      })
    }
  }, [scrollRef])
  const stop = useCallback(() => void callNative("speechStop"), [])
  const skip = useCallback((blocks) => void callNative("speechSkip", { blocks }), [])
  const togglePause = useCallback(
    () => void callNative(status === SPEECH_STATUS.PLAYING ? "speechPause" : "speechResume"),
    [status],
  )

  return {
    block: isThisArticle ? state.block : 0,
    blockCount: isThisArticle ? state.blockCount : 0,
    skip,
    start,
    status,
    stop,
    supported: true,
    togglePause,
  }
}

export default isNative ? useNativeArticleSpeech : useWebArticleSpeech

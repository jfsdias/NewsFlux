import { useStore } from "@nanostores/react"
import { useEffect, useSyncExternalStore } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { getAttachmentLinkMode, getUriScheme } from "@/utils/entry-presentation"

import "./MediaRecovery.css"

const subscribeOnline = (update) => {
  globalThis.addEventListener("online", update)
  globalThis.addEventListener("offline", update)
  return () => {
    globalThis.removeEventListener("online", update)
    globalThis.removeEventListener("offline", update)
  }
}
const isOnline = () => navigator.onLine

// What stands where a video or an audio that cannot be played was. The connection coming back is a
// try of its own, as the words promise.
const MediaRecovery = ({ audio, poster = "", src, onRetry }) => {
  const { polyglot } = useStore(polyglotState)
  const online = useSyncExternalStore(subscribeOnline, isOnline)
  const type = audio ? "audio" : "video"
  const linkMode = getAttachmentLinkMode(getUriScheme(src.trim()))

  useEffect(() => {
    globalThis.addEventListener("online", onRetry)
    return () => globalThis.removeEventListener("online", onRetry)
  }, [onRetry])

  return (
    <div className="media-recovery">
      {!audio && poster && <img alt="" className="media-recovery__poster" src={poster} />}
      <div className="media-recovery__content">
        <p role="status">
          {polyglot.t(`article_attachments.${type}_${online ? "error" : "offline"}`)}
        </p>
        {/* The two actions go to a second line together. */}
        <span className="media-recovery__actions">
          {online && linkMode !== "blocked" && (
            <a
              href={src}
              {...(linkMode === "browser" && { rel: "noopener noreferrer", target: "_blank" })}
            >
              {polyglot.t("article_attachments.open_media")}
            </a>
          )}
          <button type="button" onClick={onRetry}>
            {polyglot.t("article_attachments.retry_media")}
          </button>
        </span>
      </div>
    </div>
  )
}

export default MediaRecovery

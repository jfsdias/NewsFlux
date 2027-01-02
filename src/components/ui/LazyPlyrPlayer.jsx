import { useEffect, useRef, useState } from "react"

import MediaRecovery from "./MediaRecovery"

import ContentErrorBoundary from "@/components/ui/ContentErrorBoundary"
import useOptionalReaderModule from "@/hooks/useOptionalReaderModule"
import {
  findNearestScrollableAncestor,
  observeNearViewport,
} from "@/utils/near-viewport-activation"

const loadPlayer = () => import("./PlyrPlayer")
const DEFAULT_VIDEO_ASPECT_RATIO = "2 / 1"

const getIsAudioPlayer = ({ elementType, enclosure, sourceType, src }) => {
  if (elementType === "audio" || enclosure?.kind === "audio") {
    return true
  }

  const mimeType = sourceType || enclosure?.mime_type || ""
  return /^audio\//i.test(mimeType) || /\.(aac|m4a|mp3|ogg|wav)(?:[?#]|$)/i.test(src || "")
}

const LazyPlyrPlayer = (props) => {
  const containerRef = useRef(null)
  const activatedRef = useRef(false)
  const [isActivated, setIsActivated] = useState(false)
  const { module, error, retry } = useOptionalReaderModule("player", loadPlayer, isActivated)
  const Player = module?.default
  const isAudioPlayer = getIsAudioPlayer(props)
  const playerStyle = { ...props.style, margin: "0 auto" }
  const placeholderStyle = {
    ...playerStyle,
    width: "100%",
    // Match HTMLVideoElement's 300x150 intrinsic fallback until source metadata is available.
    ...(isAudioPlayer ? { minHeight: 54 } : { aspectRatio: DEFAULT_VIDEO_ASPECT_RATIO }),
  }
  const placeholder = <div className="lazy-plyr-player-placeholder" style={placeholderStyle} />

  useEffect(() => {
    if (!containerRef.current || activatedRef.current) {
      return
    }

    const root = findNearestScrollableAncestor(containerRef.current)

    return observeNearViewport(
      containerRef.current,
      () => {
        if (activatedRef.current) {
          return
        }

        activatedRef.current = true
        setIsActivated(true)
      },
      { root },
    )
  }, [])

  return (
    <div
      ref={containerRef}
      className="lazy-plyr-player"
      style={isActivated ? { display: "contents" } : playerStyle}
    >
      {Player ? (
        <ContentErrorBoundary label="media player" originalUrl={props.src} resetKey={props.src}>
          <Player {...props} />
        </ContentErrorBoundary>
      ) : error ? (
        <div className="media-recovery-frame" style={placeholderStyle}>
          <MediaRecovery
            audio={isAudioPlayer}
            poster={props.poster}
            src={props.src ?? ""}
            onRetry={retry}
          />
        </div>
      ) : (
        placeholder
      )}
    </div>
  )
}

export default LazyPlyrPlayer

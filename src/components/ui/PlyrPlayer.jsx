import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useRef, useState } from "react"

import MediaRecovery from "./MediaRecovery"
import addPlayerIcons from "./player-icons"

import { saveEnclosureProgression } from "@/apis"
import {
  loadOptionalReaderModule,
  ReaderConnectionRequired,
} from "@/platform/optional-reader-module"
import { authState } from "@/store/authState"
import { keepBigPlayClear } from "@/utils/big-play"
import { importWhileMounted } from "@/utils/near-viewport-activation"

import "plyr/dist/plyr.css"
import "./PlyrPlayer.css"

const NOOP = () => {}
const DEFAULT_PLYR_OPTIONS = {}
// Preserve the latest position when an entry is reopened before its API payload refreshes.
const progressionCache = new Map()

const MEDIA_TYPES = {
  HLS: "hls",
  VIDEO: "video",
  AUDIO: "audio",
}

const MIME_TYPES = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  webm: "video/webm",
  ogv: "video/ogg",
  m3u8: "application/x-mpegURL",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
}

const DEFAULT_CONTROLS = [
  "play-large",
  "rewind",
  "play",
  "fast-forward",
  "progress",
  "current-time",
  "mute",
  "volume",
  "captions",
  "settings",
  "pip",
  "airplay",
  "fullscreen",
]

const normalizeMimeType = (mimeType) => {
  if (!mimeType) {
    return ""
  }
  return mimeType.toLowerCase() === "video/m4v" ? "video/x-m4v" : mimeType
}

const getMimeType = (src, sourceType) => {
  if (sourceType) {
    return normalizeMimeType(sourceType)
  }
  if (!src) {
    return ""
  }

  const sourceWithoutQuery = src.split(/[?#]/, 1)[0]
  const extension = sourceWithoutQuery.split(".").at(-1)?.toLowerCase()
  return MIME_TYPES[extension] || ""
}

const getMediaType = (src, sourceType, elementType) => {
  const mimeType = getMimeType(src, sourceType).toLowerCase()

  if (mimeType.includes("mpegurl")) {
    return MEDIA_TYPES.HLS
  }
  if (mimeType.startsWith("video/")) {
    return MEDIA_TYPES.VIDEO
  }
  if (mimeType.startsWith("audio/")) {
    return MEDIA_TYPES.AUDIO
  }

  return elementType === "audio" ? MEDIA_TYPES.AUDIO : MEDIA_TYPES.VIDEO
}

const initHls = async (mediaElement, src, onError, isCancelled) => {
  const hlsModule = await importWhileMounted(
    () => loadOptionalReaderModule("hls", () => import("hls.js")),
    isCancelled,
  )
  if (!hlsModule) {
    return null
  }

  const { default: Hls } = hlsModule

  if (!Hls.isSupported()) {
    if (mediaElement.canPlayType("application/vnd.apple.mpegurl")) {
      mediaElement.src = src
      return null
    }
    throw new Error("HLS is not supported in this browser.")
  }

  const hls = new Hls()
  hls.loadSource(src)
  hls.attachMedia(mediaElement)
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (data.fatal && !isCancelled()) {
      onError()
    }
  })

  return hls
}

const PlyrSession = ({
  src,
  sourceType,
  elementType = "video",
  plyrOptions = DEFAULT_PLYR_OPTIONS,
  poster = "",
  style = {},
  enclosure = null,
  onPlayerInit = NOOP,
  onError,
  recovery,
}) => {
  const { server } = useStore(authState)
  const mediaRef = useRef(null)
  const playerRef = useRef(null)
  const hlsRef = useRef(null)
  const releaseBigPlayRef = useRef(null)
  const lastSavedTimeRef = useRef(0)

  const enclosureId = enclosure?.id
  const progressionCacheKey = enclosureId
    ? `${server}:${enclosure?.user_id ?? ""}:${enclosureId}`
    : ""
  const serverProgression = Number(enclosure?.media_progression) || 0
  const [initialProgression] = useState(
    () => progressionCache.get(progressionCacheKey) ?? serverProgression,
  )
  const resolvedSourceType = sourceType || enclosure?.mime_type || ""
  const mediaType = getMediaType(src, resolvedSourceType, elementType)
  const resolvedElementType = mediaType === MEDIA_TYPES.AUDIO ? "audio" : "video"
  const canSaveProgression = Boolean(enclosureId)

  useEffect(() => {
    const mediaElement = mediaRef.current
    if (!src || !mediaElement) {
      return
    }

    let isCancelled = false

    // The notice hides the player, so nothing of it may go on: not the part already loaded, whose
    // controls are gone, nor the full screen, which the notice is not in.
    const fail = () => {
      if (playerRef.current?.fullscreen?.active) {
        playerRef.current.fullscreen.exit()
      }
      mediaElement.pause()
      onError()
    }

    const handleMediaError = () => {
      const { error } = mediaElement
      if (error && error.code !== MediaError.MEDIA_ERR_ABORTED) {
        fail()
      }
    }
    mediaElement.addEventListener("error", handleMediaError)

    const initPlayer = async () => {
      try {
        const plyrModule = await importWhileMounted(
          () => loadOptionalReaderModule("plyr", () => import("plyr")),
          () => isCancelled,
        )
        if (!plyrModule) {
          return
        }

        const { default: Plyr } = plyrModule
        addPlayerIcons()
        const player = new Plyr(mediaElement, {
          controls: DEFAULT_CONTROLS,
          // Nothing from Plyr's own site: the icons are in the page, and a player that closes is
          // left without an address instead of with the site's blank video.
          loadSprite: false,
          iconUrl: "",
          blankVideo: "",
          ...plyrOptions,
        })
        playerRef.current = player
        releaseBigPlayRef.current = keepBigPlayClear(player.elements.container)
        lastSavedTimeRef.current = initialProgression

        if (canSaveProgression) {
          const restoreProgression = () => {
            if (initialProgression > 0) {
              player.currentTime = initialProgression
            }
          }

          const saveProgression = () => {
            const currentTime = Math.floor(player.currentTime)
            if (!Number.isFinite(currentTime) || currentTime === lastSavedTimeRef.current) {
              return
            }

            lastSavedTimeRef.current = currentTime
            progressionCache.set(progressionCacheKey, currentTime)
            saveEnclosureProgression(enclosureId, currentTime).catch((error) => {
              console.error("Failed to save enclosure progression:", error)
            })
          }

          player.on("loadedmetadata", restoreProgression)
          if (mediaElement.readyState >= 1) {
            restoreProgression()
          }
          player.on("timeupdate", () => {
            if (Math.abs(player.currentTime - lastSavedTimeRef.current) >= 10) {
              saveProgression()
            }
          })
          player.on("pause", saveProgression)
          player.on("ended", saveProgression)
        }

        if (mediaType === MEDIA_TYPES.HLS) {
          const hls = await initHls(mediaElement, src, fail, () => isCancelled)
          if (isCancelled) {
            hls?.destroy()
            return
          }
          hlsRef.current = hls
        } else {
          mediaElement.src = src
        }

        onPlayerInit(player)
      } catch (error) {
        if (isCancelled) {
          return
        }
        if (
          error instanceof ReaderConnectionRequired ||
          playerRef.current ||
          mediaType === MEDIA_TYPES.HLS
        ) {
          fail()
        } else {
          // Without Plyr the browser's own controls are still there, and may well play it.
          mediaElement.src = src
        }
      }
    }

    initPlayer()

    return () => {
      isCancelled = true
      mediaElement.removeEventListener("error", handleMediaError)
      releaseBigPlayRef.current?.()
      releaseBigPlayRef.current = null
      playerRef.current?.destroy()
      hlsRef.current?.destroy()
      playerRef.current = null
      hlsRef.current = null
    }
  }, [
    canSaveProgression,
    enclosureId,
    initialProgression,
    mediaType,
    onError,
    onPlayerInit,
    plyrOptions,
    progressionCacheKey,
    src,
  ])

  const MediaElement = resolvedElementType
  const mediaProps = {
    ref: mediaRef,
    className: "plyr-react plyr",
    controls: true,
    preload: "metadata",
    ...(resolvedElementType === "video" && poster ? { poster } : {}),
  }
  const mimeType = getMimeType(src, resolvedSourceType)
  const sourceProps = {
    src,
    ...(mimeType ? { type: mimeType } : {}),
  }

  return (
    <div
      className={recovery ? "media-player-failed" : undefined}
      style={{ ...style, ...(recovery ? { marginInline: "auto" } : { margin: "0 auto" }) }}
    >
      <MediaElement {...mediaProps}>
        <source {...sourceProps} />
      </MediaElement>
      {recovery}
    </div>
  )
}

// A media that cannot be played says so where the player was; "Try again" builds a new player for
// the same address.
const RecoverablePlayer = (props) => {
  const { elementType, enclosure, poster, sourceType, src } = props
  const mediaType = getMediaType(src, sourceType || enclosure?.mime_type, elementType)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)

  const handleError = useCallback(() => setFailed(true), [])
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])

  return (
    <PlyrSession
      key={attempt}
      {...props}
      recovery={
        failed && (
          <MediaRecovery
            audio={mediaType === MEDIA_TYPES.AUDIO}
            poster={poster}
            src={src}
            onRetry={retry}
          />
        )
      }
      onError={handleError}
    />
  )
}

// Another address is another media: nothing of the last one's failure carries over.
const PlyrPlayer = (props) => <RecoverablePlayer key={props.src} {...props} />

export default PlyrPlayer

import { attributesToProps, domToReact } from "html-react-parser"
import { useState } from "react"

import MediaRecovery from "./MediaRecovery"

/**
 * An audio of the article's own text: the browser's player, exactly as the article wrote it, until it
 * cannot be played. Then the notice takes its line, at its height.
 */
const ContentAudio = ({ node }) => {
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState(
    /** @type {{ height: number, src: string } | null} */ (null),
  )
  const source = node.children.find((child) => child.name === "source")
  const src = node.attribs.src || source?.attribs.src || ""

  // Another address in the same place is another audio.
  if (failure && failure.src === src) {
    return (
      <div className="media-player-failed" style={{ minHeight: failure.height }}>
        <MediaRecovery
          audio
          src={src}
          onRetry={() => {
            setFailure(null)
            setAttempt((value) => value + 1)
          }}
        />
      </div>
    )
  }

  // With several sources the browser tries one after the other: only the last one's failure, or the
  // player's own, leaves nothing to play. An audio without controls was never seen, so nobody misses it.
  const handleError = ({ currentTarget, target }) => {
    const ownError = currentTarget.error
    const isOwn = target === currentTarget && ownError && ownError.code !== 1
    const isLastSource =
      target.tagName === "SOURCE" && target.nextElementSibling?.tagName !== "SOURCE"
    if (currentTarget.controls && (isOwn || isLastSource)) {
      setFailure({ height: currentTarget.offsetHeight, src })
    }
  }

  return (
    <audio key={attempt} {...attributesToProps(node.attribs, "audio")} onError={handleError}>
      {domToReact(node.children)}
    </audio>
  )
}

export default ContentAudio

import { attributesToProps, domToReact } from "html-react-parser"
import { useState } from "react"

import MediaRecovery from "./MediaRecovery"

/**
 * An audio of the article's own text: the browser's player, exactly as the article wrote it, until it
 * cannot be played. Then the notice takes its line, at its height.
 */
const ContentAudio = ({ node }) => {
  const [attempt, setAttempt] = useState(0)
  const [failedHeight, setFailedHeight] = useState(null)
  const source = node.children.find((child) => child.name === "source")
  const src = node.attribs.src || source?.attribs.src || ""

  if (failedHeight !== null) {
    return (
      <div className="media-player-failed" style={{ minHeight: failedHeight }}>
        <MediaRecovery
          audio
          src={src}
          onRetry={() => {
            setFailedHeight(null)
            setAttempt((value) => value + 1)
          }}
        />
      </div>
    )
  }

  // With several sources the browser tries one after the other: only the last one's failure, or the
  // player's own, leaves nothing to play.
  const handleError = ({ currentTarget, target }) => {
    const ownError = currentTarget.error
    const isOwn = target === currentTarget && ownError && ownError.code !== 1
    const isLastSource = target !== currentTarget && target.nextElementSibling?.tagName !== "SOURCE"
    if (isOwn || isLastSource) {
      setFailedHeight(currentTarget.offsetHeight)
    }
  }

  return (
    <audio key={attempt} {...attributesToProps(node.attribs, "audio")} onError={handleError}>
      {domToReact(node.children)}
    </audio>
  )
}

export default ContentAudio

import { useLayoutEffect, useRef, useState } from "react"

/**
 * The immersive reader's hero: the story's lead image edge to edge at the top of the reader (under
 * the status area and the floating Back button), fading through a long gradient into the page. The
 * title block (children) sits low over the faded part. The hero's height is reserved by CSS, so
 * nothing moves when the image arrives; a missing or broken image leaves a glow in the feed's colour.
 * A story without a photo opens short, right under Back. So does one whose photo fails at once; a
 * photo that fails once the reader may be reading keeps its room, so that the text stays still.
 *
 * @param {{ alt?: string, children: import("react").ReactNode, src?: string | null,
 *   storyId?: number | string }} props `storyId`: two stories can share a photo, and each has its own
 *   first moment.
 */
// How long after the story appears its layout may still settle.
const SETTLE_MS = 300

const ImmersiveHero = ({ alt = "", children, src, storyId }) => {
  const photo = `${storyId}|${src}`
  const [state, setState] = useState(
    /** @type {{ photo: string | null, status: string, reserved?: boolean }} */ ({
      photo: null,
      status: "loading",
    }),
  )
  const shownAtRef = useRef(/** @type {number | null} */ (null))
  // Before the paint: a photo already known to be broken can fail right after it.
  useLayoutEffect(() => {
    shownAtRef.current = performance.now()
  }, [photo])
  const status = state.photo === photo ? state.status : "loading"
  const hasImage = Boolean(src) && status !== "error"

  return (
    <header
      className="imm-hero"
      data-image={hasImage ? status : "none"}
      data-reserved={state.photo === photo && state.reserved ? "" : undefined}
      data-testid="immersive-hero"
    >
      <div aria-hidden={hasImage ? undefined : true} className="imm-hero__media">
        {hasImage ? (
          <img
            key={photo}
            alt={alt}
            className="imm-hero__image"
            decoding="async"
            fetchPriority="high"
            src={src}
            onLoad={() => setState({ photo, status: "loaded" })}
            onError={() => {
              const shownAt = shownAtRef.current
              const reserved = shownAt !== null && performance.now() - shownAt > SETTLE_MS
              setState({ photo, status: "error", reserved })
            }}
          />
        ) : (
          <div className="imm-hero__glow" data-testid="immersive-hero-fallback" />
        )}
        <div aria-hidden="true" className="imm-hero__fade" />
      </div>
      <div className="imm-hero__copy">{children}</div>
    </header>
  )
}

export default ImmersiveHero

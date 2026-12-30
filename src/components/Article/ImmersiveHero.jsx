import { useEffect, useRef, useState } from "react"

/**
 * The immersive reader's hero: the story's lead image edge to edge at the top of the reader (under
 * the status area and the floating Back button), fading through a long gradient into the page. The
 * title block (children) sits low over the faded part. The hero's height is reserved by CSS, so
 * nothing moves when the image arrives; a missing or broken image leaves a glow in the feed's colour.
 * A story without a photo opens short, right under Back. So does one whose photo fails at once; a
 * photo that fails once the reader may be reading keeps its room, so that the text stays still.
 *
 * @param {{ alt?: string, children: import("react").ReactNode, src?: string | null }} props
 */
// How long after the story appears its layout may still settle.
const SETTLE_MS = 300

const ImmersiveHero = ({ alt = "", children, src }) => {
  const [state, setState] = useState({ src: null, status: "loading" })
  const shownAtRef = useRef(null)
  useEffect(() => {
    shownAtRef.current = performance.now()
  }, [src])
  const status = state.src === src ? state.status : "loading"
  const hasImage = Boolean(src) && status !== "error"

  return (
    <header
      className="imm-hero"
      data-image={hasImage ? status : "none"}
      data-reserved={state.src === src && state.reserved ? "" : undefined}
      data-testid="immersive-hero"
    >
      <div aria-hidden={hasImage ? undefined : true} className="imm-hero__media">
        {hasImage ? (
          <img
            key={src}
            alt={alt}
            className="imm-hero__image"
            decoding="async"
            fetchPriority="high"
            src={src}
            onLoad={() => setState({ src, status: "loaded" })}
            onError={() => {
              const shownAt = shownAtRef.current
              const reserved = shownAt !== null && performance.now() - shownAt > SETTLE_MS
              setState({ src, status: "error", reserved })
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

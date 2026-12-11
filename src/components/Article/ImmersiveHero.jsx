import { useState } from "react"

/**
 * The immersive reader's hero: the story's lead image edge to edge at the top of the reader (under
 * the status area and the floating Back button), fading through a long gradient into the reading
 * tint. The title block (children) sits low over the faded part. The hero's height is reserved by
 * CSS, so nothing moves when the image arrives; a missing or broken image leaves the tinted
 * gradient from the feed's colour.
 *
 * @param {{ alt?: string, children: import("react").ReactNode, src?: string | null }} props
 */
const ImmersiveHero = ({ alt = "", children, src }) => {
  const [state, setState] = useState({ src: null, status: "loading" })
  const status = state.src === src ? state.status : "loading"
  const hasImage = Boolean(src) && status !== "error"

  return (
    <header
      className="imm-hero"
      data-image={hasImage ? status : "none"}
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
            onError={() => setState({ src, status: "error" })}
            onLoad={() => setState({ src, status: "loaded" })}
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

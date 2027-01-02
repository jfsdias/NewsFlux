import { useStore } from "@nanostores/react"
import { useEffect, useRef } from "react"
import Lightbox from "yet-another-react-lightbox"
import Counter from "yet-another-react-lightbox/plugins/counter"
import Fullscreen from "yet-another-react-lightbox/plugins/fullscreen"
import Zoom from "yet-another-react-lightbox/plugins/zoom"
import "yet-another-react-lightbox/plugins/counter.css"
import "yet-another-react-lightbox/styles.css"

import { polyglotState } from "@/hooks/useLanguage"
import { claimSidewaysTouches, dropsTapAfterFlick } from "@/utils/sideways-touch"

const lightboxPlugins = [Counter, Fullscreen, Zoom]

// The viewer handles every direction itself (`touch-action: none`); its buttons keep their taps.
const canClaimViewerTouch = (target) =>
  Boolean(target.closest?.(".yarl__container")) && !target.closest("button")

const ArticleLightbox = ({
  animation,
  closeRequested,
  direction,
  index,
  open,
  slides,
  onClose,
  onExited,
  onExiting,
  onView,
}) => {
  const { polyglot } = useStore(polyglotState)
  const controllerRef = useRef(
    /** @type {import("yet-another-react-lightbox").ControllerRef | null} */ (null),
  )
  const closeRequestHandledRef = useRef(false)
  // The library's own translatable labels (buttons and dialog names) are sourced from the locale.
  const labels = {
    Previous: polyglot.t("article_images.lightbox_previous"),
    Next: polyglot.t("article_images.lightbox_next"),
    Close: polyglot.t("actions.close"),
    "Zoom in": polyglot.t("article_images.lightbox_zoom_in"),
    "Zoom out": polyglot.t("article_images.lightbox_zoom_out"),
    "Enter Fullscreen": polyglot.t("article_images.lightbox_enter_fullscreen"),
    "Exit Fullscreen": polyglot.t("article_images.lightbox_exit_fullscreen"),
  }

  useEffect(() => {
    if (!closeRequested) {
      closeRequestHandledRef.current = false
      return
    }
    if (closeRequestHandledRef.current) {
      return
    }
    closeRequestHandledRef.current = true
    if (controllerRef.current) {
      controllerRef.current.close()
    } else {
      // Asked before the viewer was on the screen (its code loads with the first photo): there is
      // nothing to animate, and it must not open afterwards.
      onClose()
    }
  }, [closeRequested, onClose])

  // A tap on Previous or Next right after a flick between photos is a tap (see
  // `claimSidewaysTouches`). The viewer lives in a portal of its own, so the page is listened to
  // while it is open: nothing behind it scrolls meanwhile.
  useEffect(() => {
    if (!open || !dropsTapAfterFlick()) {
      return
    }
    return claimSidewaysTouches(document, { canClaim: canClaimViewerTouch, everyDirection: true })
  }, [open])

  return (
    <Lightbox
      animation={animation}
      carousel={{ finite: true, padding: 0 }}
      className="article-lightbox"
      close={onClose}
      controller={{ closeOnBackdropClick: true, ref: controllerRef }}
      index={index}
      labels={labels}
      on={{ exited: onExited, exiting: onExiting, view: onView }}
      open={open}
      plugins={lightboxPlugins}
      portal={{ container: { dir: direction } }}
      slides={slides}
    />
  )
}

export default ArticleLightbox

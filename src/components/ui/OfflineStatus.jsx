import { IconCloud, IconSync } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"
import { offlineMarkShownState, offlineState } from "@/store/offlineState"
import {
  getOfflineNoticeStatus,
  OFFLINE_NOTICE_FULL_MS,
  shouldExpandOfflineNotice,
} from "@/utils/offline-status"

import "./OfflineStatus.css"

const ICONS = {
  cloud: IconCloud,
  sync: IconSync,
}

const isInsideActiveContainer = (element) =>
  Boolean(element?.isConnected && !element.closest("[inert]"))

const isBarHidden = (element) => {
  if (!element?.isConnected) {
    return true
  }
  if (element.closest("[inert], [aria-hidden='true']")) {
    return true
  }
  if (element.matches(".reader-rail--hidden:not(:focus-within)")) {
    return true
  }
  if (element.closest(".reader-action-bar--hidden:not(:focus-within)")) {
    return true
  }
  const style = globalThis.getComputedStyle(element)
  return style.display === "none" || style.visibility === "hidden" || style.opacity === "0"
}

const findHostBar = () => {
  const app = document.querySelector(".app")
  const isBookFold = Boolean(app?.hasAttribute("data-book-fold"))

  const immBar = document.querySelector(".imm-chrome.imm-chrome--bar .reader-rail")
  if (isInsideActiveContainer(immBar)) {
    return { element: immBar, kind: "reader-bar" }
  }

  const classicBar = document.querySelector(".reader-action-bar .reader-action-bar__items")
  if (classicBar?.isConnected) {
    return { element: classicBar, kind: "reader-bar" }
  }

  const immRail = document.querySelector(".imm-chrome:not(.imm-chrome--bar) .reader-rail")
  if (isInsideActiveContainer(immRail)) {
    return { element: immRail, kind: "reader-rail" }
  }

  const compactBar = document.querySelector(".compact-nav-bar .compact-nav-items")
  if (isInsideActiveContainer(compactBar)) {
    return { element: compactBar, kind: "compact-nav" }
  }

  const listRail = document.querySelector(
    ".entry-col:not([inert]) .list-control-rail:not(.list-control-rail-hidden) .list-rail-stack",
  )
  if (listRail?.isConnected) {
    return { element: listRail, kind: "list-rail" }
  }

  const dockedFooter = document.querySelector(
    ".entry-col:not([inert]) .entry-panel:not(.entry-panel-rail)",
  )
  if (dockedFooter?.isConnected) {
    return { element: dockedFooter, kind: "docked-footer" }
  }

  // On an open Duo, the medium rail sits on the left page; leave the mark on the right page.
  if (!isBookFold) {
    const mediumRail = document.querySelector(".medium-navigation-rail .medium-navigation-items")
    if (isInsideActiveContainer(mediumRail)) {
      return { element: mediumRail, kind: "medium-nav" }
    }
  }

  return null
}

const measureHostBar = (host) => {
  if (!host?.element?.isConnected) {
    return null
  }
  const { element, kind } = host
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) {
    return null
  }
  const style = globalThis.getComputedStyle(element)
  const isRtl = style.direction === "rtl"
  let x
  let y
  if (kind === "reader-rail" || kind === "list-rail") {
    x = rect.left + rect.width / 2
    y = rect.top + 14
  } else if (kind === "medium-nav") {
    const padBottom = Number.parseFloat(style.paddingBottom) || 0
    x = rect.left + rect.width / 2
    y = rect.bottom - Math.max(18, padBottom / 2)
  } else {
    x = isRtl ? rect.left + 19 : rect.right - 19
    y = rect.top + rect.height / 2
  }
  const readerTheme = element.closest("[data-reader-theme]")?.dataset.readerTheme ?? null
  return {
    hidden: isBarHidden(element),
    kind,
    readerTheme,
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
  }
}

// A quiet, non-interactive notice: reading continues from saved articles, and changes made
// offline are sent once the server answers again. Offline states show in full for 5 seconds, then
// shrink to a cloud mark on the window's active bar while keeping the sentence in the live region.
const OfflineStatus = () => {
  const { polyglot } = useStore(polyglotState)
  const state = useStore(offlineState)
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })
  const status = getOfflineNoticeStatus(state)

  const [isFull, setIsFull] = useState(() => Boolean(status?.shrinkable))
  const [expansionEpoch, setExpansionEpoch] = useState(0)
  const [prevStatus, setPrevStatus] = useState(status)
  const regionRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const statusRef = useRef(/** @type {HTMLParagraphElement | null} */ (null))

  const statusKind = status?.kind ?? null
  const prevStatusKind = prevStatus?.kind ?? null
  if (statusKind !== prevStatusKind) {
    setPrevStatus(status)
    if (!status?.shrinkable) {
      setIsFull(false)
    } else if (shouldExpandOfflineNotice(prevStatus, status)) {
      setIsFull(true)
      setExpansionEpoch((count) => count + 1)
    }
  }

  const isShrinkable = Boolean(status?.shrinkable)
  const isMark = isShrinkable && !isFull

  useEffect(() => {
    if (!isShrinkable || !isFull) {
      return
    }
    const timer = globalThis.setTimeout(() => setIsFull(false), OFFLINE_NOTICE_FULL_MS)
    return () => globalThis.clearTimeout(timer)
  }, [expansionEpoch, isFull, isShrinkable])

  useEffect(() => {
    if (!isShrinkable) {
      return
    }
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        setIsFull(true)
        setExpansionEpoch((count) => count + 1)
      }
    }
    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [isShrinkable])

  useLayoutEffect(() => {
    offlineMarkShownState.set(isMark)
    return () => offlineMarkShownState.set(false)
  }, [isMark])

  const applyAnchor = useCallback((next) => {
    const region = regionRef.current
    const pill = statusRef.current
    if (!region) {
      return
    }
    if (!next) {
      delete region.dataset.barAnchored
      delete region.dataset.readerTheme
      region.style.removeProperty("--offline-mark-x")
      region.style.removeProperty("--offline-mark-y")
      pill?.classList.remove("offline-status--bar-hidden")
      return
    }
    region.dataset.barAnchored = next.kind
    if (next.readerTheme) {
      region.dataset.readerTheme = next.readerTheme
    } else {
      delete region.dataset.readerTheme
    }
    region.style.setProperty("--offline-mark-x", `${next.x}px`)
    region.style.setProperty("--offline-mark-y", `${next.y}px`)
    pill?.classList.toggle("offline-status--bar-hidden", next.hidden)
  }, [])

  useLayoutEffect(() => {
    if (!isMark) {
      applyAnchor(null)
      return
    }
    let host = findHostBar()
    const sync = () => applyAnchor(measureHostBar(host))
    sync()

    const resizeObserver = new ResizeObserver(sync)
    const attrObserver = new MutationObserver(() => {
      const nextHost = findHostBar()
      if (nextHost?.element !== host?.element) {
        resizeObserver.disconnect()
        host = nextHost
        if (host?.element) {
          resizeObserver.observe(host.element)
        }
      }
      sync()
    })

    if (host?.element) {
      resizeObserver.observe(host.element)
      attrObserver.observe(host.element, {
        attributes: true,
        attributeFilter: ["class", "inert", "hidden", "style", "data-pill", "data-reader-theme"],
      })
      const readerChrome = host.element.closest(".imm-chrome, .reader-action-bar")
      if (readerChrome && readerChrome !== host.element) {
        attrObserver.observe(readerChrome, {
          attributes: true,
          attributeFilter: ["class", "inert", "data-chrome-state"],
        })
      }
      const articleContainer = host.element.closest(".article-container")
      if (articleContainer) {
        attrObserver.observe(articleContainer, {
          attributes: true,
          attributeFilter: ["data-reader-theme"],
        })
      }
    }

    const app = document.querySelector(".app")
    if (app) {
      attrObserver.observe(app, {
        attributes: true,
        attributeFilter: ["data-window-class", "data-reader-active", "data-book-fold"],
        childList: true,
      })
    }
    attrObserver.observe(document.body, { childList: true })
    globalThis.addEventListener("resize", sync)

    return () => {
      resizeObserver.disconnect()
      attrObserver.disconnect()
      globalThis.removeEventListener("resize", sync)
      applyAnchor(null)
    }
  }, [activeContent, applyAnchor, isMark])

  const Icon = status ? ICONS[status.icon] : null

  return (
    <div
      ref={regionRef}
      aria-live="polite"
      className={classNames("offline-status-region", {
        "offline-status-region--mark": isMark,
      })}
    >
      {status && (
        <p
          ref={statusRef}
          className={classNames("offline-status", {
            "offline-status--mark": isMark,
          })}
        >
          {Icon && <Icon aria-hidden="true" className="offline-status-icon" />}
          <span className={isMark ? "a11y-visually-hidden" : undefined}>
            {polyglot.t(status.key, { smart_count: state.pendingCount })}
          </span>
        </p>
      )}
    </div>
  )
}

export default OfflineStatus

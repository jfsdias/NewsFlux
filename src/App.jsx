import { Button, ConfigProvider, Layout, Tooltip } from "@arco-design/web-react"
import enUS from "@arco-design/web-react/es/locale/en-US"
import ptBR from "@arco-design/web-react/es/locale/pt-BR"
import { IconMenuFold } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react"

import "./App.css"
import AppNotifications from "./AppNotifications"
import AppTour from "./components/AppTour/AppTour"
import HomePageManager from "./components/HomePageManager"
import ListenBar from "./components/Listen/ListenBar"
import Main from "./components/Main/Main"
import CompactNavigation from "./components/Navigation/CompactNavigation"
import MediumNavigation from "./components/Navigation/MediumNavigation"
import Sidebar from "./components/Sidebar/Sidebar"
import SourceLookSheet from "./components/Sources/SourceLookSheet"
import OfflineStatus from "./components/ui/OfflineStatus"
import DesktopSidebarContext from "./contexts/desktop-sidebar-context"
import useArticleFontStylesheet from "./hooks/useArticleFontStylesheet"
import useFeedIconsSync from "./hooks/useFeedIconsSync"
import useLanguage, { polyglotState } from "./hooks/useLanguage"
import useScreenWidth, { hasCoarsePointerState } from "./hooks/useScreenWidth"
import useTheme from "./hooks/useTheme"
import useWindowClass from "./hooks/useWindowClass"
import { isNative } from "./platform/runtime"
import bookFoldState from "./store/bookFoldState"
import { contentState } from "./store/contentState"
import { desktopSidebarCollapsedState, toggleDesktopSidebar } from "./store/sidebarState"
import { narrowBookState, readerDockedState } from "./store/splitViewState"
import hideSpinner from "./utils/loading"
import { keepOwnTabLink } from "./utils/tab-navigation"
import {
  DESKTOP_SIDEBAR_WIDTH,
  isTouchUi,
  MEDIUM_RAIL_WIDTH,
  WINDOW_CLASSES,
} from "./utils/window-class"

import { canListenQueue } from "@/platform/listen-queue"

const canReceiveFocus = (element) =>
  Boolean(
    element?.isConnected &&
    !element.disabled &&
    element.getClientRects().length > 0 &&
    !element.closest('[inert], [aria-hidden="true"]'),
  )

const scheduleFocus = (callback) => {
  if (typeof globalThis.requestAnimationFrame === "function") {
    const frameId = globalThis.requestAnimationFrame(callback)
    return () => globalThis.cancelAnimationFrame(frameId)
  }

  const timeoutId = globalThis.setTimeout(callback, 0)
  return () => globalThis.clearTimeout(timeoutId)
}

const App = () => {
  useLanguage()
  useTheme()
  useArticleFontStylesheet()
  useFeedIconsSync()

  const { isBelowLarge } = useScreenWidth()
  const { windowClass } = useWindowClass()
  const hasCoarsePointer = useStore(hasCoarsePointerState)
  const { activeContent } = useStore(contentState, { keys: ["activeContent"] })

  const { polyglot, language: loadedLanguage } = useStore(polyglotState)
  // The Arco locale follows the language actually loaded, so a failed load that fell back to
  // en-US renders Arco in English too.
  const arcoLocale = loadedLanguage === "pt-BR" ? ptBR : enUS
  const isDesktopSidebarCollapsed = useStore(desktopSidebarCollapsedState)
  const isNarrowBook = useStore(narrowBookState)
  const isReaderDocked = useStore(readerDockedState) && !isNarrowBook
  // The open book (a vertical fold, real or synthetic): CSS lines layouts up with the crease.
  const bookFold = useStore(bookFoldState)
  // Modal and coach portals live outside .app.
  useLayoutEffect(() => {
    if (!bookFold) {
      return
    }
    const { style } = document.body
    style.setProperty("--nf-fold-left", `${bookFold.hingeLeft}px`)
    style.setProperty("--nf-fold-right", `${bookFold.rightLeft}px`)
    return () => {
      style.removeProperty("--nf-fold-left")
      style.removeProperty("--nf-fold-right")
    }
  }, [bookFold])
  const sidebarCollapseLabel = polyglot?.t("sidebar.collapse")
  const sidebarWidth = isDesktopSidebarCollapsed ? 0 : DESKTOP_SIDEBAR_WIDTH
  const desktopSidebarColumnWidth = isBelowLarge ? 0 : sidebarWidth
  const mediumNavigationColumnWidth =
    windowClass === WINDOW_CLASSES.MEDIUM && (!activeContent || isReaderDocked)
      ? MEDIUM_RAIL_WIDTH
      : 0

  // On the open book the rail's width reaches them as well, for a dialog to sit on the list's page.
  useLayoutEffect(() => {
    if (!bookFold) {
      return
    }
    const { style } = document.body
    style.setProperty("--medium-navigation-width", `${mediumNavigationColumnWidth}px`)
    return () => {
      // Braced so the cleanup returns void, not removeProperty's string.
      style.removeProperty("--medium-navigation-width")
    }
  }, [bookFold, mediumNavigationColumnWidth])

  const collapseButtonRef = useRef(null)
  const detailCloseButtonRef = useRef(null)
  const pendingFocusTargetRef = useRef(/** @type {string | null} */ (null))
  const reopenButtonRef = useRef(null)

  const collapseDesktopSidebar = useCallback(() => {
    if (desktopSidebarCollapsedState.get()) {
      return
    }

    pendingFocusTargetRef.current = "reopen"
    toggleDesktopSidebar()
  }, [])

  const expandDesktopSidebar = useCallback(() => {
    if (!desktopSidebarCollapsedState.get()) {
      return
    }

    pendingFocusTargetRef.current = "collapse"
    toggleDesktopSidebar()
  }, [])

  useEffect(() => {
    const focusTarget = pendingFocusTargetRef.current
    if (!focusTarget) {
      return
    }

    return scheduleFocus(() => {
      if (pendingFocusTargetRef.current !== focusTarget) {
        return
      }

      pendingFocusTargetRef.current = null

      // The refs hold their buttons once mounted; this effect runs after mount.
      const focusCandidates = /** @type {Array<HTMLElement | null>} */ (
        focusTarget === "collapse"
          ? [collapseButtonRef.current]
          : [reopenButtonRef.current, detailCloseButtonRef.current]
      )
      focusCandidates.find((element) => canReceiveFocus(element))?.focus({ preventScroll: true })
    })
  }, [isDesktopSidebarCollapsed])

  useEffect(() => {
    hideSpinner()
  }, [])

  const desktopSidebarContextValue = useMemo(
    () => ({
      collapseButtonRef,
      collapseDesktopSidebar,
      detailCloseButtonRef,
      expandDesktopSidebar,
      isDesktopSidebarCollapsed,
      reopenButtonRef,
    }),
    [collapseDesktopSidebar, expandDesktopSidebar, isDesktopSidebarCollapsed],
  )

  return (
    polyglot && (
      <ConfigProvider
        // The shipped locale files predate the ColorPicker section the Locale type requires;
        // Arco falls back to its defaults for the missing section at runtime.
        locale={
          /** @type {import("@arco-design/web-react/es/locale/interface").Locale} */ (
            /** @type {unknown} */ (arcoLocale)
          )
        }
      >
        <AppNotifications />
        <AppTour />
        <HomePageManager />
        <DesktopSidebarContext.Provider value={desktopSidebarContextValue}>
          <a className="skip-link" href="#main-content">
            {polyglot.t("actions.skip_to_main_content")}
          </a>
          <div
            className="app"
            data-book-fold={bookFold ? (bookFold.synthetic ? "synthetic" : "segments") : undefined}
            data-narrow-book={isNarrowBook || undefined}
            data-reader-active={Boolean(activeContent)}
            data-touch-ui={isTouchUi({ hasCoarsePointer, windowClass }) || undefined}
            data-window-class={windowClass}
            style={{
              "--desktop-sidebar-width": `${desktopSidebarColumnWidth}px`,
              "--medium-navigation-width": `${mediumNavigationColumnWidth}px`,
              ...(bookFold && {
                "--nf-fold-left": `${bookFold.hingeLeft}px`,
                "--nf-fold-right": `${bookFold.rightLeft}px`,
              }),
            }}
          >
            <div className="desktop-sidebar-slot">
              {!isBelowLarge && (
                <Layout.Sider
                  breakpoint="lg"
                  collapsible={false}
                  trigger={null}
                  width={DESKTOP_SIDEBAR_WIDTH}
                  className={`sidebar ${
                    isDesktopSidebarCollapsed ? "sidebar-collapsed" : "sidebar-expanded"
                  }`}
                >
                  {!isDesktopSidebarCollapsed && (
                    <Tooltip content={sidebarCollapseLabel} position="right">
                      <Button
                        ref={collapseButtonRef}
                        aria-controls="desktop-sidebar-navigation"
                        aria-expanded={true}
                        aria-label={sidebarCollapseLabel}
                        className="desktop-sidebar-toggle"
                        icon={<IconMenuFold aria-hidden="true" />}
                        shape="circle"
                        size="small"
                        type="secondary"
                        onClick={collapseDesktopSidebar}
                      />
                    </Tooltip>
                  )}
                  <div
                    className="desktop-sidebar-content"
                    hidden={isDesktopSidebarCollapsed}
                    id="desktop-sidebar-navigation"
                    onClickCapture={keepOwnTabLink}
                  >
                    {!isDesktopSidebarCollapsed && <Sidebar />}
                  </div>
                </Layout.Sider>
              )}
            </div>
            <Main />
            <MediumNavigation />
            <CompactNavigation />
            <OfflineStatus />
            <SourceLookSheet />
            {(isNative || canListenQueue()) && <ListenBar />}
          </div>
        </DesktopSidebarContext.Provider>
      </ConfigProvider>
    )
  )
}

export default App

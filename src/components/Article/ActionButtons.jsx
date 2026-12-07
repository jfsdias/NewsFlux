import { Button, Divider, Dropdown, Menu } from "@arco-design/web-react"
import {
  IconArrowLeft,
  IconArrowRight,
  IconCloudDownload,
  IconCopy,
  IconLaunch,
  IconLeft,
  IconMessage,
  IconMinusCircle,
  IconMoreVertical,
  IconRecord,
  IconSave,
  IconShareExternal,
  IconStar,
  IconStarFill,
  IconUnorderedList,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { memo, useRef, useState } from "react"

import ArticleTOCPanel from "./ArticleTOC"
import ReaderActionBar from "./ReaderActionBar"
import ReaderTextSheet from "./ReaderTextSheet"

import CustomTooltip from "@/components/ui/CustomTooltip"
import useDesktopSidebar from "@/hooks/useDesktopSidebar"
import useEntryActions from "@/hooks/useEntryActions"
import { polyglotState } from "@/hooks/useLanguage"
import useReaderChromeVisibility from "@/hooks/useReaderChromeVisibility"
import useReaderCommands from "@/hooks/useReaderCommands"
import useScreenWidth from "@/hooks/useScreenWidth"
import useWindowClass from "@/hooks/useWindowClass"
import {
  articleHeadingsState,
  contentState,
  isOriginalContentLoadingState,
} from "@/store/contentState"
import { dataState } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import { isRightToLeftBrowsing } from "@/utils/content-browsing-direction"
import {
  resolveReaderNavigationItems,
  shouldShowReaderActionBar,
  shouldShowTopNavigation,
} from "@/utils/reader-action-bar"
import { wallhopExternalActionUrl } from "@/utils/wallhop-external"
import "./ActionButtons.css"

const ReaderBar = memo(({ endButtons, startButtons }) => (
  <div className="reader-bar">
    <div className="reader-bar__start">{startButtons}</div>
    <div className="reader-bar__end">{endButtons}</div>
  </div>
))
ReaderBar.displayName = "ReaderBar"

const ActionButtons = ({
  isPhotoSliderVisible = false,
  optimizedReading = { available: false, enabled: false, onChange: () => {} },
  scrollContainerRef = null,
}) => {
  const { detailCloseButtonRef } = useDesktopSidebar()
  const { activeContent, isOriginalContentFetched } = useStore(contentState, {
    keys: ["activeContent", "isOriginalContentFetched"],
  })
  const isOriginalContentLoading = useStore(isOriginalContentLoadingState)
  const { hasIntegrations } = useStore(dataState, { keys: ["hasIntegrations"] })
  const { polyglot } = useStore(polyglotState)
  const headings = useStore(articleHeadingsState)

  const { contentBrowsingDirection, enableSwipeGesture } = useStore(settingsState, {
    keys: ["contentBrowsingDirection", "enableSwipeGesture"],
  })

  const wallhopExternalUrl = wallhopExternalActionUrl(activeContent?.url)
  const [dropdownVisible, setDropdownVisible] = useState(false)
  const [isTocVisible, setIsTocVisible] = useState(false)
  const [isTextSheetVisible, setIsTextSheetVisible] = useState(false)
  const tocMenuItemRef = useRef(null)
  const moreButtonRef = useRef(null)
  const actionButtonsRef = useRef(null)

  const isForcedVisible =
    dropdownVisible || isTocVisible || isTextSheetVisible || isPhotoSliderVisible

  const { isVisible, visibilityState } = useReaderChromeVisibility({
    actionButtonsRef,
    articleId: activeContent?.id,
    isForcedVisible,
    scrollContainerRef,
  })

  const hasHeadings = headings.length > 0

  const {
    handleCopyLink,
    handleFetchContent,
    handleSaveToThirdPartyServices,
    handleToggleStarred,
    handleToggleStatus,
    handleOpenLinkExternally,
  } = useEntryActions()

  const {
    canNavigateNext,
    canNavigatePrevious,
    exitDetailView,
    isResolving,
    navigateToNextArticle,
    navigateToPreviousArticle,
  } = useReaderCommands()

  const { isBelowMedium } = useScreenWidth()
  const { windowClass } = useWindowClass()
  const showActionBar = shouldShowReaderActionBar(windowClass)

  const isUnread = activeContent.status === "unread"
  const isStarred = activeContent.starred
  const isBrowsingRightToLeft = isRightToLeftBrowsing(contentBrowsingDirection)
  const actionLabels = {
    articleActions: polyglot.t("reader_chrome.article_actions"),
    close: polyglot.t("article_card.close_tooltip"),
    fetch: polyglot.t("article_card.fetch_original_tooltip"),
    more: polyglot.t("article_card.more_actions_tooltip"),
    next: polyglot.t("article_card.next_tooltip"),
    previous: polyglot.t("article_card.previous_tooltip"),
    star: isStarred
      ? polyglot.t("article_card.unstar_tooltip")
      : polyglot.t("article_card.star_tooltip"),
    status: isUnread
      ? polyglot.t("article_card.mark_as_read_tooltip")
      : polyglot.t("article_card.mark_as_unread_tooltip"),
    text: polyglot.t("reader_chrome.text_options"),
  }

  const isOriginalContentFetchDisabled = isOriginalContentFetched || isOriginalContentLoading

  const handleFetchOriginalContent = () => {
    void handleFetchContent()
  }

  const handleShare = async () => {
    if (!navigator.share) {
      console.error("Web Share API is not supported")
      return
    }

    const shareData = {
      title: activeContent.title,
      url: activeContent.url,
    }

    if (navigator.canShare && !navigator.canShare(shareData)) {
      console.error("This content cannot be shared")
      return
    }

    try {
      await navigator.share(shareData)
    } catch (error) {
      if (error.name !== "AbortError") {
        console.error("Error sharing article:", error)
      }
    }
  }

  const handleViewComments = () => window.open(activeContent.comments_url, "_blank")

  const handleOpenViaWallhop = () => {
    if (
      wallhopExternalUrl &&
      globalThis.confirm(polyglot.t("article_card.wallhop_external_consent"))
    ) {
      globalThis.open(wallhopExternalUrl, "_blank", "noopener,noreferrer")
    }
  }

  const handleDropdownVisibleChange = (visible) => {
    setDropdownVisible(visible)
    if (!visible) {
      setIsTocVisible(false)
    }
  }

  const handleMoreMenuKeyDown = (event) => {
    if (event.key !== "Escape") {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    handleTocClose()
  }

  const handleMoreMenuItemClick = (key) => {
    const shouldOpenToc = key === "table-of-contents"
    if (shouldOpenToc) {
      setIsTocVisible(true)
    }
    return !shouldOpenToc
  }

  const handleTocBack = () => {
    setIsTocVisible(false)
    requestAnimationFrame(() => tocMenuItemRef.current?.focus({ preventScroll: true }))
  }

  const handleTocClose = () => {
    handleDropdownVisibleChange(false)
    requestAnimationFrame(() => moreButtonRef.current?.focus({ preventScroll: true }))
  }

  const previousNavigation = {
    content: canNavigatePrevious,
    label: actionLabels.previous,
    navigate: navigateToPreviousArticle,
  }
  const nextNavigation = {
    content: canNavigateNext,
    label: actionLabels.next,
    navigate: navigateToNextArticle,
  }
  const leftNavigation = isBrowsingRightToLeft ? nextNavigation : previousNavigation
  const rightNavigation = isBrowsingRightToLeft ? previousNavigation : nextNavigation
  // Compact windows get previous/next in the bottom bar. Elsewhere below medium, swipe stays the
  // way to move between articles and the arrows return when it is off.
  const showNavigation = shouldShowTopNavigation({ enableSwipeGesture, isBelowMedium, windowClass })

  const navigationItems = resolveReaderNavigationItems({
    canNavigateNext,
    canNavigatePrevious,
    isResolving,
    isRightToLeft: isBrowsingRightToLeft,
  }).map(({ disabled, key }) => ({
    disabled,
    key,
    label: key === "previous" ? actionLabels.previous : actionLabels.next,
    onClick: key === "previous" ? navigateToPreviousArticle : navigateToNextArticle,
  }))

  const startButtons = (
    <>
      <CustomTooltip mini content={actionLabels.close}>
        <Button
          ref={detailCloseButtonRef}
          aria-label={actionLabels.close}
          className="reader-bar__button"
          icon={<IconLeft aria-hidden="true" />}
          shape="circle"
          type="text"
          onClick={() => exitDetailView()}
        />
      </CustomTooltip>
      {showNavigation && (
        <>
          <CustomTooltip mini content={leftNavigation.label}>
            <Button
              aria-label={leftNavigation.label}
              className="reader-bar__button"
              disabled={!leftNavigation.content || isResolving}
              icon={<IconArrowLeft aria-hidden="true" />}
              loading={isResolving}
              shape="circle"
              type="text"
              onClick={leftNavigation.navigate}
            />
          </CustomTooltip>
          <CustomTooltip mini content={rightNavigation.label}>
            <Button
              aria-label={rightNavigation.label}
              className="reader-bar__button"
              disabled={!rightNavigation.content || isResolving}
              icon={<IconArrowRight aria-hidden="true" />}
              loading={isResolving}
              shape="circle"
              type="text"
              onClick={rightNavigation.navigate}
            />
          </CustomTooltip>
        </>
      )}
    </>
  )

  const menuItem = (label, Icon) => (
    <div className="settings-menu-item">
      <span>{label}</span>
      <Icon aria-hidden="true" />
    </div>
  )

  const endButtons = (
    <>
      {!showActionBar && (
        <CustomTooltip mini content={actionLabels.star}>
          <Button
            aria-label={actionLabels.star}
            aria-pressed={Boolean(isStarred)}
            className="reader-bar__button"
            shape="circle"
            type="text"
            icon={
              isStarred ? (
                <IconStarFill aria-hidden="true" style={{ color: "var(--nf-favorite)" }} />
              ) : (
                <IconStar aria-hidden="true" />
              )
            }
            onClick={() => handleToggleStarred(activeContent)}
          />
        </CustomTooltip>
      )}
      <CustomTooltip mini content={actionLabels.text}>
        <Button
          data-reader-text-trigger
          aria-expanded={isTextSheetVisible}
          aria-haspopup="dialog"
          aria-label={actionLabels.text}
          className="reader-bar__button reader-bar__aa"
          shape="circle"
          type="text"
          onClick={() => setIsTextSheetVisible(true)}
        >
          <span aria-hidden="true">Aa</span>
        </Button>
      </CustomTooltip>
      <Dropdown
        popupVisible={dropdownVisible}
        position="br"
        trigger="click"
        triggerProps={{ className: "settings-dropdown", escToClose: true }}
        droplist={
          isTocVisible && hasHeadings ? (
            <ArticleTOCPanel onBack={handleTocBack} onClose={handleTocClose} />
          ) : (
            <Menu
              className="mobile-action-menu"
              onClickMenuItem={handleMoreMenuItemClick}
              onKeyDown={handleMoreMenuKeyDown}
            >
              <Menu.Item key="toggle-status" onClick={() => handleToggleStatus(activeContent)}>
                {menuItem(actionLabels.status, isUnread ? IconRecord : IconMinusCircle)}
              </Menu.Item>

              {navigator.share && (
                <Menu.Item key="share" onClick={handleShare}>
                  {menuItem(polyglot.t("article_card.share_tooltip"), IconShareExternal)}
                </Menu.Item>
              )}

              <Menu.Item key="copy-link" onClick={() => handleCopyLink(activeContent)}>
                {menuItem(polyglot.t("article_card.copy_link_tooltip"), IconCopy)}
              </Menu.Item>

              <Menu.Item
                key="open-in-browser"
                onClick={() => handleOpenLinkExternally(activeContent)}
              >
                {menuItem(polyglot.t("article_card.open_link_externally_tooltip"), IconLaunch)}
              </Menu.Item>

              {wallhopExternalUrl && (
                <Menu.Item key="open-with-wallhop" onClick={handleOpenViaWallhop}>
                  {menuItem(polyglot.t("article_card.open_with_wallhop"), IconLaunch)}
                </Menu.Item>
              )}

              {activeContent.comments_url !== "" && (
                <Menu.Item key="view-comments" onClick={handleViewComments}>
                  {menuItem(polyglot.t("article_card.view_comments_tooltip"), IconMessage)}
                </Menu.Item>
              )}

              <Divider style={{ margin: "4px 0" }} />

              {hasHeadings && (
                <Menu.Item key="table-of-contents" ref={tocMenuItemRef}>
                  {menuItem(
                    polyglot.t("article_toc.tooltip") || "Table of Contents",
                    IconUnorderedList,
                  )}
                </Menu.Item>
              )}

              <Menu.Item
                key="fetch_original"
                aria-busy={isOriginalContentLoading || undefined}
                disabled={isOriginalContentFetchDisabled}
                onClick={handleFetchOriginalContent}
              >
                {menuItem(actionLabels.fetch, IconCloudDownload)}
              </Menu.Item>

              {hasIntegrations && (
                <Menu.Item
                  key="save_to_third_party_services"
                  onClick={() => handleSaveToThirdPartyServices(activeContent)}
                >
                  {menuItem(
                    polyglot.t("article_card.save_to_third_party_services_tooltip"),
                    IconSave,
                  )}
                </Menu.Item>
              )}
            </Menu>
          )
        }
        onVisibleChange={handleDropdownVisibleChange}
      >
        <Button
          ref={moreButtonRef}
          aria-label={actionLabels.more}
          className="reader-bar__button"
          icon={<IconMoreVertical aria-hidden="true" />}
          shape="circle"
          type="text"
        />
      </Dropdown>
    </>
  )

  return (
    <>
      <div
        ref={actionButtonsRef}
        className={`action-buttons reader-chrome ${isBelowMedium ? "mobile" : ""} ${isVisible ? "" : "chrome-hidden"}`.trim()}
        data-chrome-state={visibilityState}
      >
        <ReaderBar endButtons={endButtons} startButtons={startButtons} />
      </div>
      {showActionBar && (
        <ReaderActionBar
          isStarred={Boolean(isStarred)}
          isVisible={isVisible}
          label={actionLabels.articleActions}
          navigationItems={navigationItems}
          openOriginalLabel={polyglot.t("reader_chrome.open_original")}
          shareLabel={polyglot.t("article_card.share_tooltip")}
          starLabel={actionLabels.star}
          visibilityState={visibilityState}
          onOpenOriginal={() => handleOpenLinkExternally(activeContent)}
          onShare={navigator.share ? handleShare : null}
          onToggleStar={() => handleToggleStarred(activeContent)}
        />
      )}
      <ReaderTextSheet
        optimizedReading={optimizedReading}
        visible={isTextSheetVisible}
        onClose={() => setIsTextSheetVisible(false)}
      />
    </>
  )
}

export default ActionButtons

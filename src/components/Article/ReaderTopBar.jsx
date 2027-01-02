import { Button, Divider, Dropdown, Menu } from "@arco-design/web-react"
import {
  IconArrowLeft,
  IconArrowRight,
  IconCheckCircle,
  IconCloudDownload,
  IconCopy,
  IconExport,
  IconEyeInvisible,
  IconFullscreen,
  IconFullscreenExit,
  IconHighlight,
  IconLaunch,
  IconLeft,
  IconMessage,
  IconMoreVertical,
  IconRecord,
  IconSave,
  IconShareExternal,
  IconSound,
  IconStar,
  IconStarFill,
  IconThunderbolt,
  IconTranslate,
  IconUnorderedList,
} from "@arco-design/web-react/icon"
import { memo } from "react"

import ArticleTOCPanel from "./ArticleTOC"

import CustomTooltip from "@/components/ui/CustomTooltip"
import OfflineMark from "@/components/ui/OfflineMark"
import { openLinkLabel } from "@/platform/runtime"
import { openHighlightsList } from "@/store/highlightsState"
import { requestMuteSource } from "@/store/muteState"
import { OFFLINE_MARK_BARS } from "@/utils/offline-status"
import { shouldShowTopNavigation } from "@/utils/reader-action-bar"

/**
 * @param {{ endButtons: import("react").ReactNode, startButtons: import("react").ReactNode }} props
 */
const ReaderBarBase = ({ endButtons, startButtons }) => (
  <div className="reader-bar">
    <div className="reader-bar__start">{startButtons}</div>
    <div className="reader-bar__end">{endButtons}</div>
  </div>
)
const ReaderBar = memo(ReaderBarBase)
ReaderBar.displayName = "ReaderBar"

const ReaderTopBar = ({
  actionButtonsRef,
  actionLabels,
  activeContent,
  canNavigateNext,
  canNavigatePrevious,
  canShare,
  commentsUrl,
  detailCloseButtonRef,
  dropdownVisible,
  enableSwipeGesture,
  exitDetailView,
  fullScreen,
  handleCopyLink,
  handleFetchOriginalContent,
  handleListen,
  handleOpenLinkExternally,
  handleOpenViaWallhop,
  handleSaveToThirdPartyServices,
  handleShare,
  handleToggleStarred,
  handleToggleStatus,
  handleViewComments,
  hasHeadings,
  hasIntegrations,
  highlightCount,
  isBelowMedium,
  isBrowsingRightToLeft,
  isOriginalContentFetchDisabled,
  isOriginalContentLoading,
  isResolving,
  sourceFullText,
  isStarred,
  isTextSheetVisible,
  isTocVisible,
  isUnread,
  isVisible,
  listenLabel,
  moreButtonRef,
  navigateToNextArticle,
  navigateToPreviousArticle,
  polyglot,
  setDropdownVisible,
  setIsTocVisible,
  setIsTextSheetVisible,
  showActionBar,
  speech,
  summary,
  tocMenuItemRef,
  translation,
  visibilityState,
  wallhopExternalUrl,
  windowClass,
}) => {
  // eslint-disable-next-line react-compiler/react-compiler -- Not compiled before the split either: measured, and not worth its size (roadmap, 2026-12-23).
  "use no memo"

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

  const startButtons = (
    <>
      <CustomTooltip mini content={actionLabels.back}>
        <Button
          ref={detailCloseButtonRef}
          aria-label={actionLabels.back}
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
      <OfflineMark bar={OFFLINE_MARK_BARS.READER_BAR} />
      {fullScreen.isOffered && (
        <CustomTooltip mini content={fullScreen.label}>
          <Button
            aria-label={fullScreen.label}
            className="reader-bar__button"
            data-action="full-screen"
            shape="circle"
            type="text"
            icon={
              fullScreen.isFullScreen ? (
                <IconFullscreenExit aria-hidden="true" />
              ) : (
                <IconFullscreen aria-hidden="true" />
              )
            }
            onClick={fullScreen.onToggle}
          />
        </CustomTooltip>
      )}
      {summary.available && (
        <CustomTooltip mini content={actionLabels.summarize}>
          <Button
            aria-haspopup="dialog"
            aria-label={actionLabels.summarize}
            className="reader-bar__button"
            data-action="summarize"
            icon={<IconThunderbolt aria-hidden="true" />}
            shape="circle"
            type="text"
            onClick={summary.onOpen}
          />
        </CustomTooltip>
      )}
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
              {speech.supported && (
                <Menu.Item key="listen" onClick={handleListen}>
                  {menuItem(listenLabel, IconSound)}
                </Menu.Item>
              )}

              {hasHeadings && (
                <Menu.Item key="table-of-contents" ref={tocMenuItemRef}>
                  {menuItem(
                    polyglot.t("article_toc.tooltip") || "Table of contents",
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

              {sourceFullText.available && (
                <Menu.Item
                  key="full_text_source"
                  aria-busy={sourceFullText.saving || undefined}
                  aria-checked={sourceFullText.enabled}
                  disabled={sourceFullText.saving}
                  role="menuitemcheckbox"
                  onClick={sourceFullText.onToggle}
                >
                  <div className="settings-menu-item">
                    <span>{actionLabels.fullText}</span>
                    <span aria-hidden="true" className="reader-action-sheet__state">
                      {actionLabels.fullTextState}
                    </span>
                  </div>
                </Menu.Item>
              )}

              {translation.available && (
                <Menu.Item key="translate" onClick={translation.onToggle}>
                  {menuItem(actionLabels.translate, IconTranslate)}
                </Menu.Item>
              )}

              <Divider style={{ margin: "4px 0" }} />

              <Menu.Item
                key="open-in-browser"
                onClick={() => handleOpenLinkExternally(activeContent)}
              >
                {menuItem(polyglot.t(openLinkLabel), IconLaunch)}
              </Menu.Item>

              {wallhopExternalUrl && (
                <Menu.Item key="open-with-wallhop" onClick={handleOpenViaWallhop}>
                  {menuItem(polyglot.t("article_card.open_with_wallhop"), IconExport)}
                </Menu.Item>
              )}

              {commentsUrl && (
                <Menu.Item key="view-comments" onClick={handleViewComments}>
                  {menuItem(polyglot.t("article_card.view_comments_tooltip"), IconMessage)}
                </Menu.Item>
              )}

              <Divider style={{ margin: "4px 0" }} />

              {highlightCount > 0 && (
                <Menu.Item key="highlights" onClick={() => openHighlightsList(activeContent.id)}>
                  {menuItem(
                    polyglot.t("highlights.count", { smart_count: highlightCount }),
                    IconHighlight,
                  )}
                </Menu.Item>
              )}

              <Menu.Item key="toggle-status" onClick={() => handleToggleStatus(activeContent)}>
                {menuItem(actionLabels.status, isUnread ? IconCheckCircle : IconRecord)}
              </Menu.Item>

              {activeContent.feed?.id && (
                <Menu.Item
                  key="mute_source"
                  onClick={() =>
                    requestMuteSource({
                      id: activeContent.feed.id,
                      title: activeContent.feed.title,
                    })
                  }
                >
                  {menuItem(polyglot.t("article_card.mute_source"), IconEyeInvisible)}
                </Menu.Item>
              )}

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

              <Divider style={{ margin: "4px 0" }} />

              <Menu.Item key="copy-link" onClick={() => handleCopyLink(activeContent)}>
                {menuItem(polyglot.t("article_card.copy_link_tooltip"), IconCopy)}
              </Menu.Item>

              {canShare && (
                <Menu.Item key="share" onClick={handleShare}>
                  {menuItem(polyglot.t("article_card.share_tooltip"), IconShareExternal)}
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
    <div
      ref={actionButtonsRef}
      className={`action-buttons reader-chrome nf-glass-bar nf-glass-bar--header ${isBelowMedium ? "mobile" : ""} ${isVisible || !showActionBar ? "" : "chrome-hidden"}`.trim()}
      data-chrome-state={visibilityState}
    >
      <ReaderBar endButtons={showActionBar ? null : endButtons} startButtons={startButtons} />
    </div>
  )
}

export default ReaderTopBar

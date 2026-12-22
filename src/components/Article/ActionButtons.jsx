import { Button, Divider, Dropdown, Menu } from "@arco-design/web-react"
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconClose,
  IconCloudDownload,
  IconCopy,
  IconExport,
  IconEyeInvisible,
  IconLaunch,
  IconLeft,
  IconLoading,
  IconMessage,
  IconMinusCircle,
  IconMore,
  IconMoreVertical,
  IconRecord,
  IconSave,
  IconShareExternal,
  IconSound,
  IconStar,
  IconStarFill,
  IconThunderbolt,
  IconTranslate,
  IconUndo,
  IconUnorderedList,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { memo, useRef, useState } from "react"

import ArticleTOCPanel from "./ArticleTOC"
import ReaderActionBar from "./ReaderActionBar"
import ReaderActionSheet from "./ReaderActionSheet"
import ReaderCoachMark from "./ReaderCoachMark"
import ReaderRail from "./ReaderRail"
import ReaderSpeechPlayer from "./ReaderSpeechPlayer"
import ReaderTextSheet from "./ReaderTextSheet"

import CustomTooltip from "@/components/ui/CustomTooltip"
import useArticleSpeech, { SPEECH_STATUS } from "@/hooks/useArticleSpeech"
import useDeskPosture from "@/hooks/useDeskPosture"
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
import { requestMuteSource } from "@/store/muteState"
import { markReaderCoachSeen, readerCoachSeenState } from "@/store/readerCoachState"
import { settingsState } from "@/store/settingsState"
import { isRightToLeftBrowsing } from "@/utils/content-browsing-direction"
import {
  fitReaderRail,
  getReaderBarRoom,
  isReaderBarLayout,
  resolveReaderRailOrder,
  shouldShowReaderCoach,
} from "@/utils/immersive-reader"
import {
  resolveReaderBarOrder,
  resolveReaderNavigationItems,
  shouldShowReaderActionBar,
  shouldShowTopNavigation,
} from "@/utils/reader-action-bar"
import { getSafeExternalUrl, openExternalUrl } from "@/utils/url"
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
  // The immersive reader swaps both bars for a floating Back button and the side rail.
  immersive = false,
  isPhotoSliderVisible = false,
  readerWidth = 0,
  optimizedReading = { available: false, enabled: false, onChange: () => {} },
  scrollContainerRef = null,
  // The summary sheet (the one hold-to-summarize opens); offered only while this article can be
  // summarized.
  summary = { available: false, onOpen: () => {} },
  // On-tap AI translation; only offered while AI is enabled for this session.
  translation = { available: false, active: false, onToggle: () => {} },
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
  const [isMoreSheetVisible, setIsMoreSheetVisible] = useState(false)
  const tocMenuItemRef = useRef(null)
  const moreButtonRef = useRef(null)
  const actionButtonsRef = useRef(null)
  const coachSeen = useStore(readerCoachSeenState)
  const isCoachVisible = shouldShowReaderCoach({ immersive, seen: coachSeen })

  const isForcedVisible =
    dropdownVisible ||
    isTocVisible ||
    isTextSheetVisible ||
    isMoreSheetVisible ||
    isPhotoSliderVisible ||
    isCoachVisible

  const { isVisible, visibilityState } = useReaderChromeVisibility({
    actionButtonsRef,
    articleId: activeContent?.id,
    immersive,
    isForcedVisible,
    scrollContainerRef,
  })

  const hasHeadings = headings.length > 0
  const speech = useArticleSpeech({
    articleId: activeContent?.id,
    content: activeContent?.content,
    scrollRef: scrollContainerRef,
    title: activeContent?.title,
  })
  const isSpeechActive = speech.status !== SPEECH_STATUS.IDLE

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
    back: polyglot.t("article_card.back_to_list_tooltip"),
    fetch: polyglot.t("article_card.fetch_original_tooltip"),
    more: polyglot.t("article_card.more_actions_tooltip"),
    next: polyglot.t("article_card.next_tooltip"),
    previous: polyglot.t("article_card.previous_tooltip"),
    star: isStarred
      ? polyglot.t("article_card.unstar_tooltip")
      : polyglot.t("article_card.star_tooltip"),
    summarize: polyglot.t("reader_chrome.summarize"),
    status: isUnread
      ? polyglot.t("article_card.mark_as_read_tooltip")
      : polyglot.t("article_card.mark_as_unread_tooltip"),
    text: polyglot.t("reader_chrome.text_options"),
    translate: translation.active
      ? polyglot.t("ai_tasks.show_original")
      : polyglot.t("ai_tasks.translate"),
  }

  const listenLabel = isSpeechActive
    ? polyglot.t("reader_chrome.listen_stop")
    : polyglot.t("reader_chrome.listen")
  const handleListen = isSpeechActive ? speech.stop : speech.start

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

  // Feed-supplied URL: only http(s), opened without an opener reference.
  const commentsUrl = getSafeExternalUrl(activeContent.comments_url)
  const handleViewComments = () => openExternalUrl(commentsUrl)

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

  const handleMoreSheetClose = () => {
    setIsMoreSheetVisible(false)
    setIsTocVisible(false)
  }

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

  const barNavigation = navigationItems.map(({ disabled, key, label, onClick }) => ({
    ariaLabel: label,
    disabled,
    icon:
      key === "previous" ? (
        <IconArrowLeft aria-hidden="true" />
      ) : (
        <IconArrowRight aria-hidden="true" />
      ),
    key,
    label:
      key === "previous" ? polyglot.t("reader_chrome.previous") : polyglot.t("reader_chrome.next"),
    onClick,
  }))

  // Tier 1: Back, Previous, Next, Star, Summarize (when available), Text, More.
  const textAction = {
    expanded: isTextSheetVisible,
    icon: <span aria-hidden="true">Aa</span>,
    key: "text",
    label: polyglot.t("reader.rail.text"),
    onClick: () => setIsTextSheetVisible(true),
    popup: "dialog",
    triggerAttr: { "data-reader-text-trigger": true },
  }
  const barItemsByKey = {
    text: textAction,
    back: {
      ariaLabel: actionLabels.back,
      icon: <IconLeft aria-hidden="true" />,
      key: "back",
      label: polyglot.t("reader_chrome.back"),
      onClick: () => exitDetailView(),
    },
    ...Object.fromEntries(barNavigation.map((item) => [item.key, item])),
    star: {
      ariaLabel: actionLabels.star,
      icon: isStarred ? (
        <IconStarFill aria-hidden="true" style={{ color: "var(--nf-favorite)" }} />
      ) : (
        <IconStar aria-hidden="true" />
      ),
      key: "star",
      label: actionLabels.star,
      onClick: () => handleToggleStarred(activeContent),
      pressed: Boolean(isStarred),
    },
    summarize: {
      icon: <IconThunderbolt aria-hidden="true" />,
      key: "summarize",
      label: actionLabels.summarize,
      onClick: summary.onOpen,
      popup: "dialog",
    },
    more: {
      ariaLabel: actionLabels.more,
      expanded: isMoreSheetVisible,
      icon: <IconMore aria-hidden="true" />,
      key: "more",
      label: polyglot.t("reader_chrome.more"),
      onClick: () => setIsMoreSheetVisible(true),
      popup: "dialog",
    },
  }
  const barItems = resolveReaderBarOrder({
    canSummarize: summary.available,
    isRightToLeft: isBrowsingRightToLeft,
  }).map((key) => barItemsByKey[key])

  // Tier 2: grouped "More" sheet. Rare or one-off actions live here, never in the bar. Groups:
  // reading this article here, opening it elsewhere, organizing it, sharing it. The wide More
  // menu keeps the same groups and order.
  const sheetGroups = [
    // The immersive rail carries Next; Previous (and the way back to Back's list) live here.
    ...(immersive
      ? [
          {
            key: "navigate",
            label: polyglot.t("reader_chrome.group_navigate"),
            items: [
              {
                Icon: IconArrowLeft,
                disabled: !canNavigatePrevious || isResolving,
                key: "previous",
                label: actionLabels.previous,
                onClick: navigateToPreviousArticle,
              },
              {
                Icon: IconLeft,
                key: "back",
                label: actionLabels.back,
                onClick: () => exitDetailView(),
              },
            ],
          },
        ]
      : []),
    {
      key: "read",
      label: polyglot.t("reader_chrome.group_read"),
      items: [
        ...(summary.available
          ? [
              {
                Icon: IconThunderbolt,
                key: "summarize",
                label: actionLabels.summarize,
                onClick: summary.onOpen,
              },
            ]
          : []),
        ...(speech.supported
          ? [
              {
                Icon: IconSound,
                key: "listen",
                label: listenLabel,
                onClick: handleListen,
              },
            ]
          : []),
        ...(hasHeadings
          ? [
              {
                Icon: IconUnorderedList,
                keepOpen: true,
                key: "table-of-contents",
                label: polyglot.t("article_toc.tooltip") || "Table of contents",
                onClick: () => setIsTocVisible(true),
              },
            ]
          : []),
        {
          Icon: IconCloudDownload,
          busy: isOriginalContentLoading,
          disabled: isOriginalContentFetchDisabled,
          key: "fetch_original",
          label: actionLabels.fetch,
          onClick: handleFetchOriginalContent,
        },
        ...(translation.available
          ? [
              {
                Icon: IconTranslate,
                key: "translate",
                label: actionLabels.translate,
                onClick: translation.onToggle,
              },
            ]
          : []),
      ],
    },
    {
      key: "open",
      label: polyglot.t("reader_chrome.group_open"),
      items: [
        {
          Icon: IconLaunch,
          key: "open-in-browser",
          label: polyglot.t("article_card.open_link_externally_tooltip"),
          onClick: () => handleOpenLinkExternally(activeContent),
        },
        ...(wallhopExternalUrl
          ? [
              {
                Icon: IconExport,
                key: "open-with-wallhop",
                label: polyglot.t("article_card.open_with_wallhop"),
                onClick: handleOpenViaWallhop,
              },
            ]
          : []),
        ...(commentsUrl
          ? [
              {
                Icon: IconMessage,
                key: "view-comments",
                label: polyglot.t("article_card.view_comments_tooltip"),
                onClick: handleViewComments,
              },
            ]
          : []),
      ],
    },
    {
      key: "organize",
      label: polyglot.t("reader_chrome.group_organize"),
      items: [
        {
          Icon: isUnread ? IconRecord : IconMinusCircle,
          key: "toggle-status",
          label: actionLabels.status,
          onClick: () => handleToggleStatus(activeContent),
        },
        ...(activeContent.feed?.id
          ? [
              {
                Icon: IconEyeInvisible,
                key: "mute_source",
                label: polyglot.t("article_card.mute_source"),
                onClick: () =>
                  requestMuteSource({
                    id: activeContent.feed.id,
                    title: activeContent.feed.title,
                  }),
              },
            ]
          : []),
        ...(hasIntegrations
          ? [
              {
                Icon: IconSave,
                key: "save_to_third_party_services",
                label: polyglot.t("article_card.save_to_third_party_services_tooltip"),
                onClick: () => handleSaveToThirdPartyServices(activeContent),
              },
            ]
          : []),
      ],
    },
    {
      key: "share",
      label: polyglot.t("reader_chrome.group_share"),
      items: [
        {
          Icon: IconCopy,
          key: "copy-link",
          label: polyglot.t("article_card.copy_link_tooltip"),
          onClick: () => handleCopyLink(activeContent),
        },
        ...(navigator.share
          ? [
              {
                Icon: IconShareExternal,
                key: "share",
                label: polyglot.t("article_card.share_tooltip"),
                onClick: handleShare,
              },
            ]
          : []),
      ],
    },
  ]

  const canShare = typeof navigator.share === "function"
  const railItemsByKey = {
    text: textAction,
    next: {
      disabled: !canNavigateNext || isResolving,
      icon: <IconArrowDown />,
      key: "next",
      label: actionLabels.next,
      onClick: navigateToNextArticle,
    },
    star: {
      icon: isStarred ? <IconStarFill /> : <IconStar />,
      key: "star",
      label: isStarred
        ? polyglot.t("reader_chrome.later_remove")
        : polyglot.t("reader_chrome.later"),
      onClick: () => handleToggleStarred(activeContent),
      pressed: Boolean(isStarred),
      tone: "later",
    },
    status: {
      icon: isUnread ? <IconClose /> : <IconUndo />,
      key: "status",
      label: actionLabels.status,
      onClick: () => handleToggleStatus(activeContent),
      tone: isUnread ? "dismiss" : undefined,
    },
    fetch: {
      busy: isOriginalContentLoading,
      disabled: isOriginalContentFetchDisabled,
      icon: isOriginalContentLoading ? <IconLoading /> : <IconCloudDownload />,
      key: "fetch",
      label: actionLabels.fetch,
      onClick: handleFetchOriginalContent,
    },
    summarize: {
      icon: <IconThunderbolt />,
      key: "summarize",
      label: actionLabels.summarize,
      onClick: summary.onOpen,
      popup: "dialog",
      tone: "summarize",
    },
    share: {
      icon: <IconShareExternal />,
      key: "share",
      label: polyglot.t("article_card.share_tooltip"),
      onClick: handleShare,
    },
    open: {
      icon: <IconLaunch />,
      key: "open",
      label: polyglot.t("reader_chrome.open_original"),
      onClick: () => handleOpenLinkExternally(activeContent),
    },
    more: {
      expanded: isMoreSheetVisible,
      icon: <IconMore />,
      key: "more",
      label: actionLabels.more,
      onClick: () => setIsMoreSheetVisible(true),
      popup: "dialog",
    },
  }

  const { fold, height, width } = useDeskPosture()
  // Until the reader is measured, the window stands in for it (they are the same on a phone).
  const barWidth = readerWidth || width
  const isBarLayout =
    immersive && !fold && isReaderBarLayout({ readerWidth: barWidth, windowHeight: height })
  const { visible, overflow } = fitReaderRail(
    resolveReaderRailOrder({ canShare, canSummarize: summary.available }),
    isBarLayout ? getReaderBarRoom(barWidth) : (fold?.bottomHeight ?? height),
  )
  if (immersive && overflow.length > 0) {
    const aliases = { open: "open-in-browser", status: "toggle-status", fetch: "fetch_original" }
    const moved = new Set(overflow.map((key) => aliases[key] ?? key))
    for (const group of sheetGroups) {
      group.items = group.items.filter((item) => !moved.has(item.key))
    }
    sheetGroups.unshift({
      key: "overflow",
      label: actionLabels.more,
      items: overflow.map((key) => {
        const item = railItemsByKey[key]
        return { ...item, Icon: item.icon.type }
      }),
    })
  }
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
                {menuItem(polyglot.t("article_card.open_link_externally_tooltip"), IconLaunch)}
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

              <Menu.Item key="toggle-status" onClick={() => handleToggleStatus(activeContent)}>
                {menuItem(actionLabels.status, isUnread ? IconRecord : IconMinusCircle)}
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

              {navigator.share && (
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

  const sheets = (
    <>
      <ReaderActionSheet
        closeLabel={polyglot.t("reader_chrome.close")}
        groups={sheetGroups}
        label={actionLabels.articleActions}
        title={polyglot.t("reader_chrome.more")}
        visible={isMoreSheetVisible && !isTocVisible}
        onClose={handleMoreSheetClose}
      />
      <ReaderActionSheet
        closeLabel={polyglot.t("reader_chrome.close")}
        groups={[]}
        label={polyglot.t("article_toc.tooltip")}
        title={polyglot.t("article_toc.tooltip")}
        visible={isMoreSheetVisible && isTocVisible}
        onClose={handleMoreSheetClose}
      >
        <ArticleTOCPanel onBack={() => setIsTocVisible(false)} onClose={handleMoreSheetClose} />
      </ReaderActionSheet>
    </>
  )

  const speechPlayer = isSpeechActive && (
    <ReaderSpeechPlayer
      aboveBar={isVisible && (immersive ? isBarLayout : showActionBar)}
      paused={speech.status === SPEECH_STATUS.PAUSED}
      labels={{
        next: polyglot.t("reader_chrome.listen_next"),
        pause: polyglot.t("reader_chrome.listen_pause"),
        player: polyglot.t("reader_chrome.listen_player"),
        previous: polyglot.t("reader_chrome.listen_previous"),
        resume: polyglot.t("reader_chrome.listen_resume"),
        stop: polyglot.t("reader_chrome.listen_stop"),
      }}
      position={polyglot.t("reader_chrome.listen_position", {
        current: speech.block + 1,
        total: speech.blockCount,
      })}
      onNext={() => speech.skip(1)}
      onPrevious={() => speech.skip(-1)}
      onStop={speech.stop}
      onTogglePause={speech.togglePause}
    />
  )

  if (immersive) {
    const railItems = visible.map((key) => railItemsByKey[key])
    const coachLabel = (key) => {
      if (key === "text") {
        return textAction.label
      }
      // Opening a story usually marks it read, so the button then offers the opposite.
      if (key === "status" && !isUnread) {
        return polyglot.t("reader_chrome.coach_status_read")
      }
      return polyglot.t(`reader_chrome.coach_${key}`)
    }
    const coachItems = railItems.map(({ icon, key, tone }) => ({
      icon,
      key,
      // Short names under the enlarged buttons; the rail itself keeps the full ones.
      label: coachLabel(key),
      tone,
    }))

    // As in the classic reader, Back only hides with the controls on compact windows and above the
    // bottom bar; elsewhere it stays pinned in its corner (the text column leaves room for it).
    const chromeClassName = [
      "imm-chrome",
      isBarLayout ? "imm-chrome--bar" : "",
      showActionBar || isBarLayout ? "" : "imm-chrome--pinned-back",
      isVisible ? "" : "imm-chrome--hidden",
    ]
      .filter(Boolean)
      .join(" ")

    return (
      <>
        <div
          ref={actionButtonsRef}
          className={chromeClassName}
          data-chrome-state={visibilityState}
          data-testid="immersive-chrome"
        >
          <CustomTooltip mini content={actionLabels.back} position="right">
            <button
              ref={detailCloseButtonRef}
              aria-label={actionLabels.back}
              className="imm-chrome__back nf-round-glass"
              data-action="back"
              type="button"
              onClick={() => exitDetailView()}
            >
              <IconLeft aria-hidden="true" />
            </button>
          </CustomTooltip>
          <ReaderRail
            isVisible={isVisible}
            items={railItems}
            label={actionLabels.articleActions}
            tooltipPosition={isBarLayout ? "top" : isBrowsingRightToLeft ? "right" : "left"}
            visibilityState={visibilityState}
          />
        </div>
        {sheets}
        {speechPlayer}
        <ReaderTextSheet
          optimizedReading={optimizedReading}
          visible={isTextSheetVisible}
          onClose={() => setIsTextSheetVisible(false)}
        />
        <ReaderCoachMark
          items={coachItems}
          visible={isCoachVisible}
          labels={{
            body: polyglot.t("reader_chrome.coach_body"),
            buttons: polyglot.t("reader_chrome.coach_buttons"),
            skip: polyglot.t("reader_chrome.coach_skip"),
            title: polyglot.t("reader_chrome.coach_title"),
          }}
          onClose={markReaderCoachSeen}
        />
      </>
    )
  }

  return (
    <>
      <div
        ref={actionButtonsRef}
        className={`action-buttons reader-chrome nf-glass-bar nf-glass-bar--header ${isBelowMedium ? "mobile" : ""} ${isVisible || !showActionBar ? "" : "chrome-hidden"}`.trim()}
        data-chrome-state={visibilityState}
      >
        <ReaderBar endButtons={showActionBar ? null : endButtons} startButtons={startButtons} />
      </div>
      {showActionBar && (
        <ReaderActionBar
          isVisible={isVisible}
          items={barItems}
          label={actionLabels.articleActions}
          visibilityState={visibilityState}
        />
      )}
      {/* An open sheet survives a fold/unfold resize across window classes. */}
      {(showActionBar || isMoreSheetVisible) && sheets}
      {speechPlayer}
      <ReaderTextSheet
        optimizedReading={optimizedReading}
        visible={isTextSheetVisible}
        onClose={() => setIsTextSheetVisible(false)}
      />
    </>
  )
}

export default ActionButtons

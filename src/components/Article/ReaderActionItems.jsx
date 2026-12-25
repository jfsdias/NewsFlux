import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconClose,
  IconCloudDownload,
  IconCopy,
  IconExport,
  IconEyeInvisible,
  IconHighlight,
  IconLaunch,
  IconLeft,
  IconLoading,
  IconMessage,
  IconMinusCircle,
  IconMore,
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

import { openLinkLabel } from "@/platform/runtime"
import { openHighlightsList } from "@/store/highlightsState"
import { requestMuteSource } from "@/store/muteState"
import { resolveReaderBarOrder, resolveReaderNavigationItems } from "@/utils/reader-action-bar"

export const buildReaderBarItems = ({
  actionLabels,
  activeContent,
  canNavigateNext,
  canNavigatePrevious,
  exitDetailView,
  handleToggleStarred,
  isBrowsingRightToLeft,
  isMoreSheetVisible,
  isResolving,
  isStarred,
  navigateToNextArticle,
  navigateToPreviousArticle,
  polyglot,
  setIsMoreSheetVisible,
  summary,
  textAction,
}) => {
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
  return barItems
}

export const buildReaderSheetGroups = ({
  actionLabels,
  activeContent,
  canNavigatePrevious,
  canShare,
  commentsUrl,
  exitDetailView,
  handleCopyLink,
  handleFetchOriginalContent,
  handleListen,
  handleOpenLinkExternally,
  handleOpenViaWallhop,
  handleSaveToThirdPartyServices,
  handleShare,
  handleToggleStatus,
  handleViewComments,
  hasHeadings,
  hasIntegrations,
  highlightCount,
  immersive,
  isOriginalContentFetchDisabled,
  isOriginalContentLoading,
  isResolving,
  isUnread,
  listenLabel,
  navigateToPreviousArticle,
  polyglot,
  setIsTocVisible,
  speech,
  summary,
  translation,
  wallhopExternalUrl,
}) => {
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
          label: polyglot.t(openLinkLabel),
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
        ...(highlightCount > 0
          ? [
              {
                Icon: IconHighlight,
                key: "highlights",
                label: polyglot.t("highlights.count", { smart_count: highlightCount }),
                onClick: () => openHighlightsList(activeContent.id),
              },
            ]
          : []),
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
        ...(canShare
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
  return sheetGroups
}

export const buildReaderRailItems = ({
  actionLabels,
  activeContent,
  canNavigateNext,
  handleFetchOriginalContent,
  handleOpenLinkExternally,
  handleShare,
  handleToggleStarred,
  handleToggleStatus,
  isMoreSheetVisible,
  isOriginalContentFetchDisabled,
  isOriginalContentLoading,
  isResolving,
  isStarred,
  isUnread,
  navigateToNextArticle,
  polyglot,
  setIsMoreSheetVisible,
  summary,
  textAction,
}) => {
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
  return railItemsByKey
}

export const applyReaderRailOverflow = ({
  actionLabels,
  immersive,
  overflow,
  railItemsByKey,
  sheetGroups,
}) => {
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
  return sheetGroups
}

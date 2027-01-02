import { Divider, Dropdown, Menu } from "@arco-design/web-react/es"
import {
  IconArrowDown,
  IconArrowUp,
  IconCheckCircle,
  IconExclamationCircle,
  IconEyeInvisible,
  IconFile,
  IconLaunch,
  IconMore,
  IconRecord,
  IconSave,
  IconSound,
  IconStar,
  IconStarFill,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react"

import ArticleSelectionCheckbox from "./ArticleSelectionCheckbox"
import NotNewsBadge from "./NotNewsBadge"
import ProminenceReasons from "./ProminenceReasons"
import { useStoryCopies } from "./StoryCopies"

import useEntryActions from "@/hooks/useEntryActions"
import useEntryExcerpt from "@/hooks/useEntryExcerpt"
import useEntrySwipe from "@/hooks/useEntrySwipe"
import { polyglotState } from "@/hooks/useLanguage"
import useLongPressContextMenu from "@/hooks/useLongPressContextMenu"
import useMarkRelativeRead from "@/hooks/useMarkRelativeRead"
import useReadingSignalImpression from "@/hooks/useReadingSignalImpression"
import { hasCoarsePointerState } from "@/hooks/useScreenWidth"
import useWindowClass from "@/hooks/useWindowClass"
import { canListenQueue, queueStories } from "@/platform/listen-queue"
import { openLinkLabel } from "@/platform/runtime"
import { contentState } from "@/store/contentState"
import { catalogFeedsByIdState, hasIntegrationsState } from "@/store/dataState"
import { visibleEntriesState } from "@/store/feedTriageState"
import { requestMuteSource } from "@/store/muteState"
import { learnedState } from "@/store/notNewsLearningState"
import { requestStoryKind } from "@/store/notNewsState"
import { ownerMarksState } from "@/store/ownerMarksState"
import { articleEntryInteractionSettingsState } from "@/store/settingsState"
import { createCardOpenState } from "@/store/storyCopiesState"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import {
  getSwipeDirectionAction,
  getSwipeLabelKeys,
  getSwipeResult,
  isSwipeSwapped,
  SWIPE_ACTIONS,
} from "@/utils/entry-swipe"
import {
  createTimedOneShotActionStore,
  MARK_ALL_READ_UNDO_DURATION_MS,
} from "@/utils/mark-all-read-undo"
import { notNewsVerdict } from "@/utils/not-news/verdict"
import { getRelativeUnreadTargetIds } from "@/utils/relative-read-targets"
import { getSourceDisplayName } from "@/utils/source-identity"
import { dismissUndoNotice, showUndoNotice } from "@/utils/undo-notice"

import "./ArticleEntry.css"

const ENTRY_CLASS_NAMES = {
  card: "grid-card-wrapper",
  column: "card-wrapper",
  list: "list-entry-wrapper",
}

// One pending swipe Undo at a time, like Mark all as read: a new swipe replaces the previous offer.
const entrySwipeUndoActions = createTimedOneShotActionStore()
const getEntrySwipeUndoNotificationId = (token) => `entry-swipe-undo-${token}`

const findCurrentEntry = (entry) =>
  contentState.get().entries.find((item) => item.id === entry.id) ?? entry

/**
 * @param {Object} props
 * @param {Object} props.articleActivation
 * @param {Array} [props.copies]
 * @param {Object} props.entry
 * @param {string} props.layout
 * @param {Function} [props.observeRead]
 * @param {string} [props.presentationClassName]
 * @param {import("react").ComponentType<Object>} props.presenter
 * @param {Object} [props.presenterProps]
 * @param {Object} [props.prominence]
 * @param {boolean} [props.hideKind]
 * @param {boolean} [props.hideSource]
 * @param {boolean} [props.selectionMode]
 * @param {boolean} [props.bulkSelected]
 * @param {boolean} [props.compactRow]
 * @param {boolean} [props.swipeable]
 * @param {boolean} [props.selectionDisabled]
 * @param {Function} [props.onToggleSelection]
 * @param {Function} [props.onSelectionCheckboxFocus]
 */
const ArticleEntry = ({
  articleActivation,
  copies,
  entry,
  layout,
  observeRead,
  presentationClassName,
  presenter: Presenter,
  // Extra presenter props (the editorial list decides media and deck per module).
  presenterProps,
  prominence,
  hideKind = false,
  hideSource = false,
  selectionMode = false,
  bulkSelected = false,
  compactRow = false,
  // Swipe is on for rows by default; the editorial list also enables it on leads and tiles.
  swipeable,
  selectionDisabled = false,
  onToggleSelection,
  onSelectionCheckboxFocus,
}) => {
  const { enableContextMenu, markReadOnScroll, swipeLeftAction } = useStore(
    articleEntryInteractionSettingsState,
  )
  const { infoFrom } = useStore(contentState, { keys: ["infoFrom"] })
  const { marks } = useStore(ownerMarksState)
  const learned = useStore(learnedState)
  const notNews = notNewsVerdict(entry, marks[String(entry.id)], learned)
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  const hasIntegrations = useStore(hasIntegrationsState)
  const { polyglot } = useStore(polyglotState)
  const { isCompact } = useWindowClass()
  const selectedState = useMemo(() => createCardOpenState(entry.id), [entry.id])
  const isSelected = useStore(selectedState)
  const isUnread = entry.status === "unread"
  const isStarred = entry.starred
  const displayTitle = getEntryDisplayTitle(
    entry.title,
    polyglot.t("article_card.untitled_article"),
  )
  const storyCopies = useStoryCopies({
    articleActivation,
    copies: selectionMode ? null : copies,
    displayTitle,
    entry,
    hasMenu: enableContextMenu,
  })
  const sourceFeed = catalogFeedsById.get(String(entry.feed?.id)) ?? entry.feed ?? {}
  const sourceName = getSourceDisplayName(sourceFeed) ?? ""
  const sourceDescriptionId = `${useId()}-source`
  const [showReasons, setShowReasons] = useState(false)
  const contextMenuId = `article-entry-menu-${useId()}`

  const {
    handleSaveToThirdPartyServices,
    handleToggleStarred,
    handleToggleStatus,
    handleOpenLinkExternally,
  } = useEntryActions()
  const { dropdownProps, longPressProps, menuProps, openContextMenu } = useLongPressContextMenu({
    disabled: !enableContextMenu,
  })
  const hasCoarsePointer = useStore(hasCoarsePointerState)
  const markRelativeRead = useMarkRelativeRead()
  const entryRef = useRef(null)
  useReadingSignalImpression(entryRef, entry)
  const isContextMenuOpen = dropdownProps.popupVisible
  // Targets are derived from the displayed list only when the menu opens, so closed rows never
  // subscribe to list changes.
  const relativeTargetAvailability = useMemo(() => {
    if (!isContextMenuOpen) {
      return { above: false, below: false }
    }

    const displayedEntries = visibleEntriesState.get()
    return {
      above: getRelativeUnreadTargetIds(displayedEntries, entry.id, "above").length > 0,
      below: getRelativeUnreadTargetIds(displayedEntries, entry.id, "below").length > 0,
    }
  }, [entry.id, isContextMenuOpen])

  useLayoutEffect(() => {
    if (!isUnread || !markReadOnScroll || infoFrom === "history") {
      return
    }

    return observeRead(entryRef.current, entry)
  }, [entry, infoFrom, isUnread, markReadOnScroll, observeRead])

  const previewContent = useEntryExcerpt(entry)
  const { getPrimaryLinkProps, openInReactFlux, opensSourceOnCardClick } = articleActivation
  const primaryLinkProps = getPrimaryLinkProps(entry)
  const describedBy = [primaryLinkProps["aria-describedby"], sourceDescriptionId]
    .filter(Boolean)
    .join(" ")
  const accessibleLabel = isUnread
    ? polyglot.t("article_card.unread_article_aria_label", { title: displayTitle })
    : displayTitle
  // `compactRow` lets Home use the same compact row at every width (strips, Fold open grid).
  const isCompactRow = (isCompact || compactRow) && layout === "column"
  // List rows and tiles name the story; Home's compact rows too.
  const cardActionsLabel =
    isCompactRow || presentationClassName
      ? polyglot.t("article_card.more_actions_for", { title: displayTitle })
      : polyglot.t("article_card.card_quick_actions_tooltip")
  const selectionCheckboxLabel = polyglot.t(
    bulkSelected ? "article_selection.deselect_article" : "article_selection.select_article",
    { title: accessibleLabel },
  )
  const menuOpenAction = opensSourceOnCardClick
    ? {
        icon: <IconFile aria-hidden="true" />,
        key: "open-in-reactflux",
        label: polyglot.t("article_card.open_in_reactflux_tooltip"),
        onClick: () => openInReactFlux(entry),
      }
    : {
        icon: <IconLaunch aria-hidden="true" />,
        key: "open-in-browser",
        label: polyglot.t(openLinkLabel),
        onClick: () => handleOpenLinkExternally(entry),
      }
  const isEditorialCard = !selectionMode && (layout === "card" || layout === "column")
  const toggleForSwipe = useCallback(
    (action, target) =>
      action === SWIPE_ACTIONS.STAR ? handleToggleStarred(target) : handleToggleStatus(target),
    [handleToggleStarred, handleToggleStatus],
  )
  const handleSwipeCommit = useCallback(
    (action) => {
      const current = findCurrentEntry(entry)
      const expected = getSwipeResult(action, current)
      const { done } = getSwipeLabelKeys(action, current)
      toggleForSwipe(action, current)

      const previousToken = entrySwipeUndoActions.getCurrentToken()
      if (previousToken !== null) {
        entrySwipeUndoActions.clear(previousToken)
        dismissUndoNotice(getEntrySwipeUndoNotificationId(previousToken))
      }
      let token
      token = entrySwipeUndoActions.replace(
        { action, entryId: entry.id, expected },
        {
          durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
          onExpire: () => dismissUndoNotice(getEntrySwipeUndoNotificationId(token)),
        },
      )
      const undo = () => {
        const pending = entrySwipeUndoActions.consume(token)
        dismissUndoNotice(getEntrySwipeUndoNotificationId(token))
        if (!pending) {
          return
        }
        const latest = findCurrentEntry(entry)
        const stillApplied =
          pending.expected.kind === SWIPE_ACTIONS.STAR
            ? latest.starred === pending.expected.value
            : latest.status === pending.expected.value
        // Undo only reverses this swipe; if something else already changed the entry, leave it.
        if (stillApplied) {
          toggleForSwipe(pending.action, latest)
        }
      }
      // reveal: false — one swiped row never unfolds a folded header; the same swipe reverses it.
      showUndoNotice({
        id: getEntrySwipeUndoNotificationId(token),
        message: polyglot.t(done),
        detail: displayTitle,
        duration: MARK_ALL_READ_UNDO_DURATION_MS,
        reveal: false,
        undoLabel: polyglot.t("actions.undo"),
        onUndo: undo,
        onClose: () => entrySwipeUndoActions.clear(token),
      })
    },
    [displayTitle, entry, polyglot, toggleForSwipe],
  )
  // Rows (the column layout, compact rows on phones) on touch only, never while selecting or with
  // the row menu open.
  const canSwipe =
    hasCoarsePointer && (swipeable ?? layout === "column") && !selectionMode && !isContextMenuOpen
  const swipeSwapped = isSwipeSwapped(swipeLeftAction)
  const { isSwiping, swipeAction, swipeOffset, swipeProps } = useEntrySwipe({
    enabled: canSwipe,
    onCommit: handleSwipeCommit,
    swapped: swipeSwapped,
  })
  // What the uncovered strip names: the action this direction does, armed (coloured) once a
  // release would commit it.
  const swipeDirectionAction = getSwipeDirectionAction(swipeOffset, swipeSwapped)
  const swipeIndicator =
    isSwiping && swipeDirectionAction ? (
      <span
        aria-hidden="true"
        data-side={swipeOffset < 0 ? "right" : "left"}
        className={classNames("entry-swipe-indicator", {
          "entry-swipe-indicator-armed": swipeAction !== null,
          "entry-swipe-indicator-star": swipeDirectionAction === SWIPE_ACTIONS.STAR,
        })}
      >
        {swipeDirectionAction === SWIPE_ACTIONS.STAR ? (
          isStarred ? (
            <IconStar />
          ) : (
            <IconStarFill />
          )
        ) : isUnread ? (
          <IconCheckCircle />
        ) : (
          <IconRecord />
        )}
        <span className="entry-swipe-indicator-label">
          {polyglot.t(getSwipeLabelKeys(swipeDirectionAction, entry).indicator)}
        </span>
      </span>
    ) : null
  const swipeClassNames = {
    "entry-swipe-enabled": canSwipe,
    "entry-swiping": isSwiping,
  }
  const swipeStyle = isSwiping ? { "--entry-swipe-offset": `${swipeOffset}px` } : undefined
  const entryStateClassNames = {
    "context-menu-enabled": enableContextMenu,
    read: !isUnread,
    selected: isSelected,
    unread: isUnread,
  }
  const focusFirstMenuItem = () =>
    globalThis.requestAnimationFrame?.(() => {
      document
        .querySelector(`#${CSS.escape(contextMenuId)}`)
        ?.querySelector('[role="menuitem"]:not([aria-disabled="true"])')
        ?.focus({ preventScroll: true })
    })
  const handleOpenCardActions = (event) => {
    event.preventDefault()
    event.stopPropagation()
    openContextMenu(event.currentTarget, event.currentTarget)
    if (event.detail === 0) {
      focusFirstMenuItem()
    }
  }
  // Keyboard: Shift+F10 or the context-menu key on a focused row opens its actions, as a right
  // click does. The menu's first item takes focus.
  const handleLinkKeyDown = (event) => {
    primaryLinkProps.onKeyDown?.(event)
    if (
      event.defaultPrevented ||
      !enableContextMenu ||
      !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    openContextMenu(event.currentTarget, event.currentTarget)
    focusFirstMenuItem()
  }
  // While selecting, the story is no link: a tap anywhere on it is a tap on its checkbox, and there
  // is no address that the browser or the phone app could open. The list's keys still reach it.
  const linkProps = selectionMode
    ? { tabIndex: -1, onClick: () => onToggleSelection?.(entry.id) }
    : { ...primaryLinkProps, "aria-label": accessibleLabel }
  const storyProps = {
    ...presenterProps,
    displayTitle,
    entry,
    feed: sourceFeed,
    // The list's header already names the source of every story.
    hideSource,
    metaBadge: notNews && !hideKind && (
      <NotNewsBadge
        entry={entry}
        isStatic={selectionMode || !isEditorialCard}
        label={notNews.label}
      />
    ),
    previewContent,
    sourceDescriptionId,
    sourceName,
  }
  const articleLink = (
    <a
      {...linkProps}
      ref={entryRef}
      {...longPressProps}
      aria-current={isSelected ? "true" : undefined}
      aria-describedby={describedBy}
      aria-keyshortcuts={enableContextMenu ? "Shift+F10" : undefined}
      data-entry-id={entry.id}
      data-story-copies={copies?.length || undefined}
      className={classNames(
        "article-entry",
        ENTRY_CLASS_NAMES[layout],
        presentationClassName,
        entryStateClassNames,
      )}
      onKeyDown={handleLinkKeyDown}
    >
      {!isEditorialCard && <Presenter {...storyProps} />}
    </a>
  )
  const cardQuickActions = isEditorialCard ? (
    <button
      aria-controls={contextMenuId}
      aria-expanded={isContextMenuOpen}
      aria-haspopup="menu"
      aria-label={cardActionsLabel}
      className="card-quick-actions"
      disabled={!enableContextMenu}
      type="button"
      onClick={handleOpenCardActions}
      onContextMenu={longPressProps.onContextMenu}
    >
      <IconMore aria-hidden="true" />
    </button>
  ) : null
  // The popup's own box carries a margin (ArticleEntry.css), so Arco's fit-to-viewport keeps
  // the menu clear of every screen edge.
  const cardActionTriggerProps = {
    ...dropdownProps.triggerProps,
    className: isEditorialCard ? "row-action-popup card-quick-actions-popup" : "row-action-popup",
  }

  return (
    <>
      {storyCopies.sheet}
      {showReasons && prominence && (
        <ProminenceReasons prominence={prominence} onClose={() => setShowReasons(false)} />
      )}
      <Dropdown
        {...dropdownProps}
        disabled={!enableContextMenu}
        position="bl"
        trigger="contextMenu"
        triggerProps={cardActionTriggerProps}
        droplist={
          <Menu {...menuProps} className="mobile-action-menu" id={contextMenuId}>
            <Menu.Item key="toggle-status" onClick={() => handleToggleStatus(entry)}>
              <div className="settings-menu-item">
                <span>
                  {isUnread
                    ? polyglot.t("article_card.mark_as_read_tooltip")
                    : polyglot.t("article_card.mark_as_unread_tooltip")}
                </span>
                {isUnread ? (
                  <IconCheckCircle aria-hidden="true" />
                ) : (
                  <IconRecord aria-hidden="true" />
                )}
              </div>
            </Menu.Item>

            <Menu.Item key="toggle-starred" onClick={() => handleToggleStarred(entry)}>
              <div className="settings-menu-item">
                <span>
                  {isStarred
                    ? polyglot.t("article_card.unstar_tooltip")
                    : polyglot.t("article_card.star_tooltip")}
                </span>
                {isStarred ? (
                  <IconStarFill aria-hidden="true" style={{ color: "var(--nf-favorite)" }} />
                ) : (
                  <IconStar aria-hidden="true" />
                )}
              </div>
            </Menu.Item>

            <Menu.Item key={menuOpenAction.key} onClick={menuOpenAction.onClick}>
              <div className="settings-menu-item">
                <span>{menuOpenAction.label}</span>
                {menuOpenAction.icon}
              </div>
            </Menu.Item>

            {canListenQueue() && (
              <Menu.Item
                key="add-to-listening"
                data-testid="add-to-listening"
                onClick={() => void queueStories([entry])}
              >
                <div className="settings-menu-item">
                  <span>{polyglot.t("listen.add_to_queue")}</span>
                  <IconSound aria-hidden="true" />
                </div>
              </Menu.Item>
            )}

            <Divider style={{ margin: "4px 0" }} />

            {storyCopies.menuItem}
            {hasIntegrations && (
              <Menu.Item
                key="save-to-third-party-services"
                onClick={() => handleSaveToThirdPartyServices(entry)}
              >
                <div className="settings-menu-item">
                  <span>{polyglot.t("article_card.save_to_third_party_services_tooltip")}</span>
                  <IconSave aria-hidden="true" />
                </div>
              </Menu.Item>
            )}

            {entry.feed?.id && (
              <Menu.Item
                key="mute-source"
                onClick={() => requestMuteSource({ id: entry.feed.id, title: entry.feed.title })}
              >
                <div className="settings-menu-item">
                  <span>{polyglot.t("article_card.mute_source")}</span>
                  <IconEyeInvisible aria-hidden="true" />
                </div>
              </Menu.Item>
            )}

            <Menu.Item
              key="story-kind"
              data-testid="story-kind-action"
              onClick={() => requestStoryKind([entry])}
            >
              <div className="settings-menu-item">
                <span>{polyglot.t(notNews ? "not_news.change_kind" : "not_news.not_news")}</span>
                <IconExclamationCircle aria-hidden="true" />
              </div>
            </Menu.Item>

            <Divider style={{ margin: "4px 0" }} />

            <Menu.Item
              key="mark-articles-above-read"
              aria-disabled={!relativeTargetAvailability.above}
              disabled={!relativeTargetAvailability.above}
              onClick={() => void markRelativeRead(entry.id, "above")}
            >
              <div className="settings-menu-item">
                <span>{polyglot.t("article_card.mark_articles_above_as_read_tooltip")}</span>
                <IconArrowUp aria-hidden="true" />
              </div>
            </Menu.Item>

            <Menu.Item
              key="mark-articles-below-read"
              aria-disabled={!relativeTargetAvailability.below}
              disabled={!relativeTargetAvailability.below}
              onClick={() => void markRelativeRead(entry.id, "below")}
            >
              <div className="settings-menu-item">
                <span>{polyglot.t("article_card.mark_articles_below_as_read_tooltip")}</span>
                <IconArrowDown aria-hidden="true" />
              </div>
            </Menu.Item>

            {prominence && (
              <Menu.Item key="prominence" onClick={() => setShowReasons(true)}>
                <div className="settings-menu-item prominence-action">
                  {polyglot.t("prominence.why")}
                </div>
              </Menu.Item>
            )}
          </Menu>
        }
      >
        {selectionMode ? (
          <div
            className={classNames("article-entry-shell article-entry-shell-selection-mode", {
              "bulk-selection-selected": bulkSelected,
            })}
          >
            <ArticleSelectionCheckbox
              checked={bulkSelected}
              disabled={selectionDisabled}
              entryId={entry.id}
              label={selectionCheckboxLabel}
              onFocus={onSelectionCheckboxFocus}
              onToggle={onToggleSelection}
            />
            {articleLink}
          </div>
        ) : isEditorialCard ? (
          <div
            {...swipeProps}
            data-swipe-action={isSwiping ? (swipeAction ?? "none") : undefined}
            style={swipeStyle}
            className={classNames(
              "article-entry-card-shell",
              ENTRY_CLASS_NAMES[layout],
              presentationClassName,
              entryStateClassNames,
              swipeClassNames,
              { "article-entry-compact-row": isCompactRow },
            )}
          >
            {swipeIndicator}
            {articleLink}
            <div className="article-entry-card-content">
              <Presenter
                {...storyProps}
                compactRow={isCompactRow}
                copiesButton={storyCopies.button}
                quickActions={cardQuickActions}
              />
            </div>
          </div>
        ) : (
          // Always there: a link that changed parents when its first copy arrives would be a new link.
          <div className="list-entry-shell">
            {articleLink}
            {storyCopies.button}
          </div>
        )}
      </Dropdown>
    </>
  )
}

export default memo(ArticleEntry)

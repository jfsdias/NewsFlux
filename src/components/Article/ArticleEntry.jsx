import { Button, Divider, Dropdown, Menu, Notification, Tooltip } from "@arco-design/web-react/es"
import {
  IconArrowDown,
  IconArrowUp,
  IconBook,
  IconExclamationCircle,
  IconEyeInvisible,
  IconLaunch,
  IconMinusCircle,
  IconMore,
  IconRecord,
  IconSave,
  IconStar,
  IconStarFill,
  IconUndo,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react"

import ReaderActionSheet from "./ReaderActionSheet"

import useEntryActions from "@/hooks/useEntryActions"
import useEntrySwipe from "@/hooks/useEntrySwipe"
import { polyglotState } from "@/hooks/useLanguage"
import useLongPressContextMenu from "@/hooks/useLongPressContextMenu"
import useMarkRelativeRead from "@/hooks/useMarkRelativeRead"
import useReadingSignalImpression from "@/hooks/useReadingSignalImpression"
import { hasCoarsePointerState } from "@/hooks/useScreenWidth"
import useWindowClass from "@/hooks/useWindowClass"
import { openLinkLabel } from "@/platform/runtime"
import { contentState, createEntrySelectedState } from "@/store/contentState"
import { catalogFeedsByIdState, hasIntegrationsState } from "@/store/dataState"
import { feedTriageProjectionState } from "@/store/feedTriageState"
import { requestMuteSource } from "@/store/muteState"
import {
  clearOwnerMark,
  ownerMarkByIdState,
  restoreOwnerMarks,
  setOwnerMark,
  snapshotOwnerMarks,
} from "@/store/ownerMarksState"
import { articleEntryInteractionSettingsState, settingsState } from "@/store/settingsState"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import {
  getSwipeDirectionAction,
  getSwipeLabelKeys,
  getSwipeResult,
  isSwipeSwapped,
  SWIPE_ACTIONS,
} from "@/utils/entry-swipe"
import { feedTriageT } from "@/utils/feed-triage/strings"
import {
  createTimedOneShotActionStore,
  MARK_ALL_READ_UNDO_DURATION_MS,
  UNDO_BUTTON_CLASS_NAME,
  UNDO_SNACKBAR_CLASS_NAME,
} from "@/utils/mark-all-read-undo"
import { showOwnerMarkToast } from "@/utils/owner-mark-feedback"
import { PROMINENCE_WEIGHTS } from "@/utils/prominence/score"
import { getRelativeUnreadTargetIds } from "@/utils/relative-read-targets"
import { getSourceDisplayName } from "@/utils/source-identity"

import "./ArticleEntry.css"

const ENTRY_CLASS_NAMES = {
  card: "grid-card-wrapper",
  column: "card-wrapper",
  list: "list-entry-wrapper",
}

const NAMED_HTML_ENTITIES = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  quot: '"',
}

const extractTextFromHtml = (html) => {
  if (!html) {
    return ""
  }

  return html
    .replaceAll(/<[^>]*>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll(/&#(\d+);/g, (match, digits) => {
      const codePoint = Number(digits)
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10_ff_ff
        ? String.fromCodePoint(codePoint)
        : match
    })
    .replaceAll(/&([a-z]+);/g, (_match, entity) => NAMED_HTML_ENTITIES[entity] ?? "")
    .trim()
}

// One pending swipe Undo at a time, like Mark all as read: a new swipe replaces the previous offer.
const entrySwipeUndoActions = createTimedOneShotActionStore()
const getEntrySwipeUndoNotificationId = (token) => `entry-swipe-undo-${token}`

const findCurrentEntry = (entry) =>
  contentState.get().entries.find((item) => item.id === entry.id) ?? entry

function prominenceReasons({ components, otherSources, affinityFromServer }) {
  const keys = Object.keys(components)
    .filter((key) => components[key] * PROMINENCE_WEIGHTS[key] > 0)
    .toSorted(
      (a, b) => components[b] * PROMINENCE_WEIGHTS[b] - components[a] * PROMINENCE_WEIGHTS[a],
    )
    .slice(0, 3)
  return keys.length > 0
    ? keys.map((key) =>
        key === "coverage" && otherSources === 1
          ? "one"
          : key === "affinity" && affinityFromServer
            ? "affinity_server"
            : key,
      )
    : ["fallback"]
}

const ArticleEntry = ({
  articleActivation,
  entry,
  layout,
  observeRead,
  presentationClassName,
  presenter: Presenter,
  // Extra presenter props (the editorial list decides media and deck per module).
  presenterProps,
  prominence,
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
  const { language } = useStore(settingsState, { keys: ["language"] })
  const triage = useStore(feedTriageProjectionState)
  // The owner's own mark on this story ("clickbait" | "not-clickbait" | null), local only.
  const ownerMark = useStore(ownerMarkByIdState).get(entry.id) ?? null
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  const hasIntegrations = useStore(hasIntegrationsState)
  const { polyglot } = useStore(polyglotState)
  const { isCompact } = useWindowClass()
  const selectedState = useMemo(() => createEntrySelectedState(entry.id), [entry.id])
  const isSelected = useStore(selectedState)
  const isUnread = entry.status === "unread"
  const isStarred = entry.starred
  const displayTitle = getEntryDisplayTitle(
    entry.title,
    polyglot.t("article_card.untitled_article"),
  )
  const sourceFeed = catalogFeedsById.get(String(entry.feed?.id)) ?? entry.feed ?? {}
  // Feed triage (L3): a discreet badge in the meta line, with the top signals in the tooltip.
  const clickbait = triage.clickbaitById?.[Number(entry.id)]
  const triageLocale = { locale: language }
  const clickbaitBadge = clickbait?.isClickbait ? (
    <Tooltip
      trigger="hover"
      content={
        <div className="clickbait-tooltip" data-testid="clickbait-tooltip">
          <div className="clickbait-tooltip-title">
            {feedTriageT("tooltip_title", triageLocale)}
          </div>
          <ul className="clickbait-tooltip-signals">
            {(clickbait.signals ?? []).map((signal) => (
              <li key={signal}>{feedTriageT(`signals.${signal}`, triageLocale)}</li>
            ))}
          </ul>
        </div>
      }
    >
      <button
        aria-label={feedTriageT("badge_label", triageLocale)}
        className="clickbait-badge"
        data-entry-id={entry.id}
        data-testid="clickbait-badge"
        type="button"
        onClick={(event) => event.preventDefault()}
      >
        {feedTriageT("badge_label", triageLocale)}
      </button>
    </Tooltip>
  ) : null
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
  const { dropdownProps, longPressProps, openContextMenu } = useLongPressContextMenu({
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

    const displayedEntries = contentState.get().entries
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

  const previewContent = useMemo(
    () =>
      typeof entry.previewText === "string"
        ? entry.previewText
        : extractTextFromHtml(entry.content),
    [entry.content, entry.previewText],
  )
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
    { title: displayTitle },
  )
  const menuOpenAction = opensSourceOnCardClick
    ? {
        icon: <IconBook aria-hidden="true" />,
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
        Notification.remove(getEntrySwipeUndoNotificationId(previousToken))
      }
      let token
      token = entrySwipeUndoActions.replace(
        { action, entryId: entry.id, expected },
        {
          durationMs: MARK_ALL_READ_UNDO_DURATION_MS,
          onExpire: () => Notification.remove(getEntrySwipeUndoNotificationId(token)),
        },
      )
      const undo = () => {
        const pending = entrySwipeUndoActions.consume(token)
        Notification.remove(getEntrySwipeUndoNotificationId(token))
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
      Notification.success({
        id: getEntrySwipeUndoNotificationId(token),
        className: UNDO_SNACKBAR_CLASS_NAME,
        title: polyglot.t(done),
        content: displayTitle,
        duration: MARK_ALL_READ_UNDO_DURATION_MS,
        btn: (
          <Button className={UNDO_BUTTON_CLASS_NAME} onClick={undo}>
            {polyglot.t("actions.undo")}
          </Button>
        ),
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
          <IconMinusCircle />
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
    "bulk-selection-selected": bulkSelected,
    "context-menu-enabled": enableContextMenu,
    read: !isUnread,
    selected: isSelected,
    unread: isUnread,
  }
  // Owner marks commit at once (no confirm dialog) and offer Undo in a toast for ~4 s. Marking
  // clickbait never marks the story read and never hides it by itself.
  const entryFeedId = () => entry.feed?.id ?? entry.feed_id ?? null
  const handleOwnerMark = (mark) => {
    const before = snapshotOwnerMarks()
    if (!setOwnerMark(entry.id, mark, entryFeedId())) {
      return
    }
    showOwnerMarkToast({
      polyglot,
      titleKey:
        mark === "clickbait" ? "owner_marks.marked_clickbait" : "owner_marks.marked_not_clickbait",
      smartCount: 1,
      // Undo restores the whole-map snapshot taken before the mark.
      undo: () => restoreOwnerMarks(before),
    })
  }
  const handleClearOwnerMark = () => {
    const before = snapshotOwnerMarks()
    if (!clearOwnerMark(entry.id)) {
      return
    }
    showOwnerMarkToast({
      polyglot,
      titleKey: "owner_marks.cleared",
      smartCount: 1,
      undo: () => restoreOwnerMarks(before),
    })
  }
  const handleOpenCardActions = (event) => {
    event.preventDefault()
    event.stopPropagation()
    openContextMenu(event.currentTarget, event.currentTarget)
    if (event.detail === 0) {
      globalThis.requestAnimationFrame?.(() => {
        document
          .querySelector(`#${CSS.escape(contextMenuId)}`)
          ?.querySelector('[role="menuitem"]:not([aria-disabled="true"])')
          ?.focus({ preventScroll: true })
      })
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
    globalThis.requestAnimationFrame?.(() => {
      document
        .querySelector(`#${CSS.escape(contextMenuId)}`)
        ?.querySelector('[role="menuitem"]:not([aria-disabled="true"])')
        ?.focus({ preventScroll: true })
    })
  }
  const articleLink = (
    <a
      {...primaryLinkProps}
      ref={entryRef}
      {...longPressProps}
      aria-current={isSelected ? "true" : undefined}
      aria-describedby={describedBy}
      aria-keyshortcuts={enableContextMenu ? "Shift+F10" : undefined}
      aria-label={accessibleLabel}
      data-entry-id={entry.id}
      className={classNames(
        "article-entry",
        ENTRY_CLASS_NAMES[layout],
        presentationClassName,
        entryStateClassNames,
      )}
      onKeyDown={handleLinkKeyDown}
    >
      {!isEditorialCard && (
        <Presenter
          {...presenterProps}
          displayTitle={displayTitle}
          entry={entry}
          feed={sourceFeed}
          metaBadge={clickbaitBadge}
          previewContent={previewContent}
          sourceDescriptionId={sourceDescriptionId}
          sourceName={sourceName}
        />
      )}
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
      {showReasons && prominence && (
        <ReaderActionSheet
          visible
          closeLabel={polyglot.t("reader_chrome.close")}
          label={polyglot.t("prominence.why")}
          title={polyglot.t("prominence.why")}
          onClose={() => setShowReasons(false)}
        >
          <ul className="prominence-reasons">
            {prominenceReasons(prominence).map((key) => (
              <li key={key}>{polyglot.t(`prominence.${key}`, { n: prominence.otherSources })}</li>
            ))}
          </ul>
        </ReaderActionSheet>
      )}
      <Dropdown
        {...dropdownProps}
        disabled={!enableContextMenu}
        position="bl"
        trigger="contextMenu"
        triggerProps={cardActionTriggerProps}
        droplist={
          <Menu className="mobile-action-menu" id={contextMenuId}>
            <Menu.Item key={menuOpenAction.key} onClick={menuOpenAction.onClick}>
              <div className="settings-menu-item">
                <span>{menuOpenAction.label}</span>
                {menuOpenAction.icon}
              </div>
            </Menu.Item>

            <Divider style={{ margin: "4px 0" }} />

            {prominence && (
              <Menu.Item key="prominence" onClick={() => setShowReasons(true)}>
                <div className="settings-menu-item prominence-action">
                  {polyglot.t("prominence.why")}
                </div>
              </Menu.Item>
            )}
            <Menu.Item key="toggle-status" onClick={() => handleToggleStatus(entry)}>
              <div className="settings-menu-item">
                <span>
                  {isUnread
                    ? polyglot.t("article_card.mark_as_read_tooltip")
                    : polyglot.t("article_card.mark_as_unread_tooltip")}
                </span>
                {isUnread ? (
                  <IconMinusCircle aria-hidden="true" />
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

            {ownerMark !== "clickbait" && (
              <Menu.Item
                key="mark-clickbait"
                data-testid="mark-clickbait-action"
                onClick={() => handleOwnerMark("clickbait")}
              >
                <div className="settings-menu-item">
                  <span>{polyglot.t("article_list.mark_clickbait_action")}</span>
                  <IconExclamationCircle aria-hidden="true" />
                </div>
              </Menu.Item>
            )}

            {ownerMark !== "not-clickbait" && (
              <Menu.Item
                key="not-clickbait"
                data-testid="not-clickbait-action"
                onClick={() => handleOwnerMark("not-clickbait")}
              >
                <div className="settings-menu-item">
                  <span>{polyglot.t("article_list.not_clickbait_action")}</span>
                  <IconRecord aria-hidden="true" />
                </div>
              </Menu.Item>
            )}

            {ownerMark && (
              <Menu.Item
                key="clear-mark"
                data-testid="clear-mark-action"
                onClick={handleClearOwnerMark}
              >
                <div className="settings-menu-item">
                  <span>{polyglot.t("article_list.clear_mark_action")}</span>
                  <IconUndo aria-hidden="true" />
                </div>
              </Menu.Item>
            )}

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
          </Menu>
        }
      >
        {selectionMode ? (
          <div className="article-entry-shell article-entry-shell-selection-mode">
            <label className="article-selection-checkbox-target">
              <input
                data-bulk-entry-checkbox
                aria-label={selectionCheckboxLabel}
                checked={bulkSelected}
                className="article-selection-checkbox"
                data-bulk-entry-id={entry.id}
                disabled={!isUnread || selectionDisabled}
                type="checkbox"
                onChange={() => onToggleSelection?.(entry.id)}
                onClick={(event) => event.stopPropagation()}
                onFocus={() => onSelectionCheckboxFocus?.(entry.id)}
              />
              <span className="a11y-visually-hidden">{selectionCheckboxLabel}</span>
            </label>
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
                {...presenterProps}
                compactRow={isCompactRow}
                displayTitle={displayTitle}
                entry={entry}
                feed={sourceFeed}
                metaBadge={clickbaitBadge}
                previewContent={previewContent}
                quickActions={cardQuickActions}
                sourceDescriptionId={sourceDescriptionId}
                sourceName={sourceName}
              />
            </div>
          </div>
        ) : (
          articleLink
        )}
      </Dropdown>
    </>
  )
}

export default memo(ArticleEntry)

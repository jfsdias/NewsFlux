import { Button } from "@arco-design/web-react"
import {
  IconCheck,
  IconClose,
  IconCopy,
  IconExclamationCircle,
  IconRecord,
  IconShareExternal,
} from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { memo } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import { canShareLinks } from "@/platform/bridge"

const ArticleSelectionControls = memo(
  ({
    available,
    disabled,
    mode,
    selectedCount,
    selectedUnreadCount,
    busy,
    selectTriggerRef,
    onEnter,
    onCancel,
    onMarkAsRead,
    onMarkClickbait,
    onMarkNotClickbait,
    onShare,
  }) => {
    const { polyglot } = useStore(polyglotState)

    if (!available) {
      return null
    }

    if (!mode) {
      return (
        <Button
          ref={selectTriggerRef}
          className="nf-glass-control article-selection-trigger"
          disabled={disabled}
          onClick={onEnter}
        >
          {polyglot.t("article_selection.select_articles")}
        </Button>
      )
    }

    const nothingToDo = disabled || busy || selectedCount === 0
    const canShare = canShareLinks()
    return (
      <div className="article-selection-controls">
        <div className="article-selection-main">
          <Button
            data-selection-fallback
            aria-label={polyglot.t("article_selection.cancel")}
            className="nf-glass-control article-selection-cancel"
            disabled={busy}
            icon={<IconClose aria-hidden="true" />}
            shape="circle"
            onClick={onCancel}
          />
          <span aria-live="polite" className="article-selection-count" role="status">
            {polyglot.t("article_selection.selected_count", { smart_count: selectedCount })}
          </span>
          <Button
            className="nf-glass-control article-selection-share"
            data-testid="selection-share"
            disabled={nothingToDo}
            onClick={onShare}
          >
            {canShare ? <IconShareExternal aria-hidden="true" /> : <IconCopy aria-hidden="true" />}
            {polyglot.t(canShare ? "article_selection.share" : "article_selection.copy_links")}
          </Button>
          <Button
            data-selection-primary
            className="nf-glass-control article-selection-mark-read"
            disabled={nothingToDo || selectedUnreadCount === 0}
            loading={busy}
            onClick={onMarkAsRead}
          >
            <IconCheck aria-hidden="true" />
            {polyglot.t("article_selection.mark_as_read")}
          </Button>
        </div>
        <div className="article-selection-marks">
          <Button
            aria-label={polyglot.t("article_list.mark_clickbait_action")}
            className="nf-glass-control article-selection-mark-clickbait"
            data-testid="selection-mark-clickbait"
            disabled={nothingToDo}
            onClick={onMarkClickbait}
          >
            <IconExclamationCircle aria-hidden="true" />
            {polyglot.t("article_selection.clickbait")}
          </Button>
          <Button
            className="nf-glass-control article-selection-not-clickbait"
            data-testid="selection-not-clickbait"
            disabled={nothingToDo}
            onClick={onMarkNotClickbait}
          >
            <IconRecord aria-hidden="true" />
            {polyglot.t("article_list.not_clickbait_action")}
          </Button>
        </div>
      </div>
    )
  },
)

ArticleSelectionControls.displayName = "ArticleSelectionControls"

export default ArticleSelectionControls

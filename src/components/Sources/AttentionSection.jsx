import { Modal } from "@arco-design/web-react"
import { IconLaunch } from "@arco-design/web-react/icon"
import { useState } from "react"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import { confirmDialogProps } from "@/utils/confirm-dialog"
import describeFeedError from "@/utils/feed-error-copy"
import {
  ATTENTION_VISIBLE_LIMIT,
  getFeedFailureCount,
  getOpenableSiteUrl,
} from "@/utils/source-attention"
import { formatShortAge } from "@/utils/source-health"

// What the card says about each retry outcome. Outcomes that remove the card (recovered) are
// announced by the app's notification instead.
const RETRY_RESULTS = {
  "metadata-reload-failure": { tone: "error", key: "result_request_failure" },
  disabled: { tone: "info", key: "result_paused" },
  "request-failure": { tone: "error", key: "result_request_failure" },
  "still-error": { tone: "error", key: "result_still_error" },
}

const statusLine = ({ feed, health, polyglot }) => {
  if (health.status === "paused") {
    return polyglot.t("sources.attention.paused_note")
  }
  if (health.status === "stale") {
    return polyglot.t("sources.attention.stale_note", { smart_count: health.days })
  }
  return polyglot.t(`sources.attention.error.${describeFeedError(feed.parsing_error_message).key}`)
}

const AttentionCard = ({ actions, feed, health, polyglot, onResolved }) => {
  const [busy, setBusy] = useState(null)
  const [result, setResult] = useState(/** @type {{ tone: string, text: string } | null} */ (null))
  const t = (key, params) => polyglot.t(`sources.attention.${key}`, params)
  const { status } = health
  const siteUrl = getOpenableSiteUrl(feed)
  const failures = getFeedFailureCount(feed)
  const retrying = actions.retryingFeedIds?.has(String(feed.id)) ?? false
  const working = busy !== null || retrying
  const details = status === "error" ? describeFeedError(feed.parsing_error_message).details : ""

  const run = async (name, task) => {
    setBusy(name)
    setResult(null)
    try {
      return await task()
    } finally {
      setBusy(null)
    }
  }

  const retry = async () => {
    const outcome = await run("retry", () => actions.retryFeedHealth(feed))
    if (outcome?.status === "recovered") {
      onResolved()
    } else if (RETRY_RESULTS[outcome?.status]) {
      const { key, tone } = RETRY_RESULTS[outcome.status]
      setResult({ tone, text: t(key) })
    }
  }

  const refresh = async () => {
    const refreshed = await run("retry", () => actions.handleRefreshFeed(feed))
    setResult(
      refreshed
        ? { tone: "success", text: t("result_refreshed") }
        : { tone: "error", text: t("result_refresh_failure") },
    )
  }

  const changeDisabled = async (name, task) => {
    const outcome = await run(name, () => task(feed))
    if (outcome?.status === "updated") {
      onResolved()
    } else if (outcome?.status === "request-failure") {
      setResult({ tone: "error", text: t(`${name}_error`, { title: feed.title }) })
    }
  }

  const confirmDisable = () =>
    Modal.confirm({
      ...confirmDialogProps,
      cancelText: polyglot.t("search.cancel"),
      content: t("disable_confirm_content", { title: feed.title }),
      okText: t("disable"),
      title: t("disable_confirm_title"),
      onOk: () => changeDisabled("disable", actions.disableFeed),
    })

  const actionButton = ({ labelKey, name, onClick, text }) => (
    <button
      aria-busy={busy === name}
      aria-label={t(labelKey, { title: feed.title })}
      className="sources-attention-action"
      data-attention-action={name}
      disabled={working}
      type="button"
      onClick={onClick}
    >
      {busy === name ? t("working") : text}
    </button>
  )

  return (
    <article
      aria-label={feed.title}
      className="sources-attention-card"
      data-attention-status={status}
      data-feed-attention-id={feed.id}
    >
      <header className="sources-attention-head">
        <FeedSourceMark className="sources-feed-icon" feed={feed} size={24} />
        <h3 className="sources-attention-name">{feed.title}</h3>
      </header>
      <p className="sources-attention-message">{statusLine({ feed, health, polyglot })}</p>
      <p className="sources-attention-meta">
        {health.checkedAt === null
          ? t("never_checked")
          : t("checked", { age: formatShortAge(health.checkedAt) })}
        {status === "error" && failures > 0 && (
          <>
            {" · "}
            {t("failed_times", { smart_count: failures })}
          </>
        )}
      </p>
      {status === "error" && (
        <details className="sources-attention-details">
          <summary>{t("details")}</summary>
          <p>{details || t("details_empty")}</p>
        </details>
      )}
      <div className="sources-attention-actions">
        {status === "error" &&
          actionButton({
            labelKey: "retry_label",
            name: "retry",
            text: t("retry"),
            onClick: retry,
          })}
        {status === "stale" &&
          actionButton({
            labelKey: "refresh_label",
            name: "retry",
            text: t("refresh"),
            onClick: refresh,
          })}
        {status === "paused" &&
          actionButton({
            labelKey: "resume_label",
            name: "resume",
            text: t("resume"),
            onClick: () => changeDisabled("resume", actions.resumeFeed),
          })}
        {siteUrl && (
          <a
            aria-label={t("open_site_label", { title: feed.title })}
            className="sources-attention-action"
            href={siteUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t("open_site")}
            <IconLaunch aria-hidden="true" />
          </a>
        )}
        <button
          aria-label={t("edit_url_label", { title: feed.title })}
          className="sources-attention-action"
          data-attention-action="edit"
          disabled={working}
          type="button"
          onClick={() => actions.handleEditFeed(feed, { focusFeedUrl: true })}
        >
          {t("edit_url")}
        </button>
        {status === "error" &&
          actionButton({
            labelKey: "disable_label",
            name: "disable",
            text: t("disable"),
            onClick: confirmDisable,
          })}
      </div>
      {result && (
        <p className="sources-attention-result" data-tone={result.tone} role="status">
          {result.text}
        </p>
      )}
    </article>
  )
}

// Sources that are failing, paused or stale, above the category list. Rendered only when there is
// at least one, so a healthy library shows nothing here.
// Whether all of them are on show is the page's state: the cards on show decide where its columns
// break on the open book.
const AttentionSection = ({
  actions,
  expanded,
  headingRef,
  items,
  polyglot,
  onResolved,
  onToggle,
}) => {
  const shown = expanded ? items : items.slice(0, ATTENTION_VISIBLE_LIMIT)
  const hidden = items.length - ATTENTION_VISIBLE_LIMIT

  return (
    <section
      aria-labelledby="sources-attention-heading"
      className="sources-attention"
      data-testid="sources-attention"
    >
      <h2
        ref={headingRef}
        className="sources-attention-title"
        id="sources-attention-heading"
        tabIndex={-1}
      >
        {polyglot.t("sources.attention.title")}
        <span className="sources-attention-count">
          {polyglot.t("sources.attention.count", { smart_count: items.length })}
        </span>
      </h2>
      <ul className="sources-attention-list">
        {shown.map(({ feed, health }) => (
          <li key={feed.id} className="sources-attention-item">
            <AttentionCard
              actions={actions}
              feed={feed}
              health={health}
              polyglot={polyglot}
              onResolved={onResolved}
            />
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button
          aria-expanded={expanded}
          className="sources-attention-toggle"
          type="button"
          onClick={onToggle}
        >
          {expanded
            ? polyglot.t("sources.attention.show_less")
            : polyglot.t("sources.attention.show_more", { smart_count: hidden })}
        </button>
      )}
    </section>
  )
}

export default AttentionSection

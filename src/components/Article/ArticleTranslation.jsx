import { useId } from "react"

import AiShortVersionSource from "./AiShortVersionSource"

import { TRANSLATION_LANGUAGES } from "@/utils/ai-task-contract"
import {
  aiTaskErrorMessageKey,
  isAccountFailure,
  shownErrorCode,
} from "@/utils/article-summary-errors"
import "./ArticleTranslation.css"

/**
 * @param {{ level: number, children: import("react").ReactNode, key?: import("react").Key }} props
 */
const Heading = ({ level, children }) => {
  const Tag = /** @type {"h1" | "h2" | "h3" | "h4" | "h5" | "h6"} */ (`h${level}`)
  return <Tag>{children}</Tag>
}

/**
 * The translated article, in place of the original body: headings, paragraphs, lists, quotes and
 * code blocks (kept verbatim) in the source order. Plain text only: nothing here is HTML.
 */
export const ArticleTranslationBody = ({ nodes }) =>
  nodes.map((node) => {
    switch (node.type) {
      case "heading": {
        return (
          <Heading key={node.key} level={node.level}>
            {node.text}
          </Heading>
        )
      }
      case "list": {
        const List = node.ordered ? "ol" : "ul"
        return (
          <List key={node.key}>
            {node.items.map((item) => (
              <li key={item.key}>{item.text}</li>
            ))}
          </List>
        )
      }
      case "quote": {
        return (
          <blockquote key={node.key}>
            <p>{node.text}</p>
          </blockquote>
        )
      }
      case "code": {
        return (
          <pre key={node.key}>
            <code>{node.text}</code>
          </pre>
        )
      }
      default: {
        return <p key={node.key}>{node.text}</p>
      }
    }
  })

/**
 * Where the translated text stops: the rest is still loading, paused after the per-tap limit
 * (Continue), or failed (Try again). The reader reaches this at the end of the translated part.
 */
export const ArticleTranslationPending = ({ polyglot, translation }) => {
  const t = (key) => polyglot.t(`ai_tasks.${key}`)
  const { status } = translation
  const message =
    { loading: "translation_rest_loading", paused: "translation_rest_paused" }[status] ??
    "translation_rest_missing"
  const resumable = ["paused", "partial", "error"].includes(status)
  return (
    <div className="article-translation-pending">
      <p>{t(message)}</p>
      {resumable && (
        <button
          className="article-translation-banner__button"
          type="button"
          onClick={translation.retry}
        >
          {t(status === "paused" ? "translation_continue" : "retry")}
        </button>
      )}
    </div>
  )
}

/**
 * "Translated by AI · Show original" banner with the session-only target language, progress,
 * and the partial-failure / retry states. The Reader UI stays English; only the article changes.
 */
export const ArticleTranslationBanner = ({ polyglot, translation, style }) => {
  const t = (key, options) => polyglot.t(`ai_tasks.${key}`, options)
  const { errorCode, progress, status } = translation
  const loading = status === "loading"
  const failed = status === "partial" || status === "error"
  const languageId = useId()
  return (
    <section
      aria-busy={loading || undefined}
      aria-label={t("translation_label")}
      className="article-translation-banner"
      data-status={status}
      data-testid="article-translation-banner"
      style={style}
    >
      <p aria-live="polite" className="article-translation-banner__status" role="status">
        {loading &&
          (progress?.total > 1
            ? t("translation_loading_progress", { done: progress.done, total: progress.total })
            : t("translation_loading"))}
        {status === "done" && t("translated_by_ai")}
        {status === "partial" && t("translation_partial")}
        {status === "paused" && t("translation_paused")}
        {status === "partial" && isAccountFailure(errorCode) && " "}
        {(status === "error" || (status === "partial" && isAccountFailure(errorCode))) &&
          polyglot.t(aiTaskErrorMessageKey(errorCode))}
        {status === "insufficient" && t("translation_insufficient")}
        {status === "model_unavailable" && t("model_unavailable")}
        {failed && shownErrorCode(errorCode) && (
          <span className="article-translation-banner__code">
            {" "}
            {polyglot.t("article_intelligence.error_code", { code: errorCode })}
          </span>
        )}
      </p>
      {status === "done" && translation.modelLabel && (
        <p className="article-translation-banner__meta">
          {t("translation_provenance", { model: translation.modelLabel })}
        </p>
      )}
      {translation.fromShortVersion && (
        <AiShortVersionSource polyglot={polyglot} onRedo={translation.redoWithFullText} />
      )}
      <div className="article-translation-banner__actions">
        <label className="article-translation-banner__language" htmlFor={languageId}>
          <span>{t("translation_language")}</span>
          <select
            disabled={loading}
            id={languageId}
            value={translation.targetLanguage}
            onChange={(event) => translation.changeLanguage(event.target.value)}
          >
            {TRANSLATION_LANGUAGES.map((language) => (
              <option key={language} value={language}>
                {t(`language_${language}`)}
              </option>
            ))}
          </select>
        </label>
        {(failed || status === "paused") && (
          <button
            className="article-translation-banner__button"
            type="button"
            onClick={translation.retry}
          >
            {t(status === "paused" ? "translation_continue" : "retry")}
          </button>
        )}
        {!loading && translation.otherEngine && (
          <button
            className="article-translation-banner__button"
            type="button"
            onClick={translation.translateWithOther}
          >
            {polyglot.t(`article_intelligence.use_${translation.otherEngine}`)}
          </button>
        )}
        <button
          className="article-translation-banner__button article-translation-banner__button--primary"
          type="button"
          onClick={translation.showOriginal}
        >
          {t("show_original")}
        </button>
      </div>
    </section>
  )
}

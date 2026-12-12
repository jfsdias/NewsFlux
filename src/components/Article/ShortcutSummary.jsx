import { useId, useState } from "react"

import "./ShortcutSummary.css"

const REFUSED_MESSAGES = {
  format: "article_intelligence.shortcut_refused_format",
  mismatch: "article_intelligence.shortcut_refused_mismatch",
  no_request: "article_intelligence.shortcut_refused_mismatch",
  expired: "article_intelligence.shortcut_refused_expired",
}

/**
 * While the Shortcut runs: how to bring its answer back (Paste summary), the way out (Use
 * NewsFlux instead), and what went wrong when it can be told. `articleSummary` is the
 * useArticleSummary result.
 */
export const ShortcutSummaryWaiting = ({ articleSummary, polyglot }) => {
  const fieldId = useId()
  const [manual, setManual] = useState(false)
  const [text, setText] = useState("")
  const { shortcutError, shortcutName, shortcutOpened } = articleSummary

  const paste = async () => {
    let clipboard = null
    try {
      clipboard = await globalThis.navigator.clipboard.readText()
    } catch {
      clipboard = null
    }
    if (typeof clipboard !== "string") {
      // No clipboard access (or the reader declined it): paste into the field instead.
      setManual(true)
      return
    }
    articleSummary.acceptShortcutResult(clipboard)
  }

  return (
    <div
      className="shortcut-summary shortcut-summary--waiting"
      data-testid="shortcut-summary-waiting"
    >
      <p aria-live="polite" className="shortcut-summary__status" role="status">
        {polyglot.t("article_intelligence.shortcut_waiting", { name: shortcutName })}
      </p>
      {shortcutOpened === false && (
        <p className="shortcut-summary__hint" role="status">
          {polyglot.t("article_intelligence.shortcut_not_opened")}
        </p>
      )}
      {shortcutError && (
        <p className="shortcut-summary__error" role="alert">
          {polyglot.t(REFUSED_MESSAGES[shortcutError] ?? REFUSED_MESSAGES.format)}
        </p>
      )}
      <div className="shortcut-summary__actions">
        <button
          className="shortcut-summary__button shortcut-summary__button--primary"
          type="button"
          onClick={() => void paste()}
        >
          {polyglot.t("article_intelligence.shortcut_paste")}
        </button>
        <button
          className="shortcut-summary__button"
          type="button"
          onClick={() => void articleSummary.summarizeWithServer()}
        >
          {polyglot.t("article_intelligence.shortcut_use_server")}
        </button>
      </div>
      {manual && (
        <form
          className="shortcut-summary__manual"
          onSubmit={(event) => {
            event.preventDefault()
            articleSummary.acceptShortcutResult(text)
          }}
        >
          <label htmlFor={fieldId}>{polyglot.t("article_intelligence.shortcut_paste_field")}</label>
          <textarea
            autoComplete="off"
            className="shortcut-summary__field"
            id={fieldId}
            rows={4}
            spellCheck={false}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button className="shortcut-summary__button" type="submit">
            {polyglot.t("article_intelligence.shortcut_paste_use")}
          </button>
        </form>
      )}
    </div>
  )
}

// The Shortcut's answer, as plain text (never HTML). The label says only what NewsFlux knows:
// the text came back from the reader's Shortcut on this device.
export const ShortcutSummaryResult = ({ result, shortcutName, polyglot }) => (
  <div
    className="article-intelligence-summary__result shortcut-summary"
    data-testid="shortcut-summary-result"
  >
    <h2>{polyglot.t("article_intelligence.summary")}</h2>
    <p className="shortcut-summary__text">{result.summary}</p>
    {result.truncated && (
      <p className="article-intelligence-summary__status" role="status">
        {polyglot.t("article_intelligence.shortcut_truncated")}
      </p>
    )}
    <p className="article-intelligence-summary__meta">
      {polyglot.t("article_intelligence.shortcut_provenance", { name: shortcutName })}
    </p>
  </div>
)

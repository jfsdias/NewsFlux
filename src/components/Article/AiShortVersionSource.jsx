/**
 * Says an AI result (summary or translation) was made from the feed's short version Miniflux
 * holds, while the full text stays on screen, and offers to save the full text and redo it.
 * Saving replaces the short version in Miniflux, so it goes through the same save path.
 */
const AiShortVersionSource = ({ polyglot, onRedo }) => (
  <div className="ai-short-version-source" data-testid="ai-short-version-source">
    <p className="ai-short-version-source__label">{polyglot.t("ai_tasks.short_source_label")}</p>
    <button className="ai-short-version-source__redo" type="button" onClick={onRedo}>
      {polyglot.t("ai_tasks.short_source_redo")}
    </button>
  </div>
)

export default AiShortVersionSource

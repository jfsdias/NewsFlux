import { Switch } from "@arco-design/web-react"

import "./HomeIntelligence.css"

/**
 * Essentials preferences inside the Home tools sheet. State lives in HomeEssentials so the section
 * and these controls always agree; nothing here is persisted and no scores are shown.
 */
const PreferenceButtons = ({ controls, kind, id, moreLabel, lessLabel }) => {
  const value = controls.preferences[kind][id] ?? 0
  const set = (next) =>
    controls.updatePreferences({
      ...controls.preferences,
      [kind]: { ...controls.preferences[kind], [id]: value === next ? 0 : next },
    })
  return (
    <div className="home-intelligence-actions">
      <button aria-pressed={value === 1} type="button" onClick={() => set(1)}>
        {moreLabel}
      </button>
      <button aria-pressed={value === -1} type="button" onClick={() => set(-1)}>
        {lessLabel}
      </button>
    </div>
  )
}

const SourceReview = ({ polyglot, rows }) => (
  <details>
    <summary>{polyglot.t("home_intelligence.source_review")}</summary>
    <p>{polyglot.t("home_intelligence.source_review_scope")}</p>
    {rows.length === 0 ? (
      <p>{polyglot.t("home_intelligence.source_review_empty")}</p>
    ) : (
      <>
        <div aria-hidden="true" className="source-review-heading">
          <span>{polyglot.t("home_intelligence.source_review_name")}</span>
          <span>{polyglot.t("home_intelligence.source_review_entries")}</span>
          <span>{polyglot.t("home_intelligence.source_review_related")}</span>
        </div>
        <ul className="source-review-list">
          {rows.map((source) => (
            <li key={source.id}>
              <span>{source.name}</span>
              <span>
                <span className="visually-hidden">
                  {polyglot.t("home_intelligence.source_review_entries")}:{" "}
                </span>
                {source.entryCount}
              </span>
              <span>
                <span className="visually-hidden">
                  {polyglot.t("home_intelligence.source_review_related")}:{" "}
                </span>
                {source.relatedCount ?? polyglot.t("home_intelligence.source_review_unavailable")}
              </span>
            </li>
          ))}
        </ul>
      </>
    )}
  </details>
)

const HomeIntelligence = ({
  categories,
  controls,
  enabled,
  personalizationNote,
  polyglot,
  sourceReview,
  sources,
  onToggleEnabled,
}) => {
  const title = polyglot.t("home_intelligence.title")
  const { activeCategoryId, activeFeedId } = controls
  return (
    <section aria-label={title} className="home-intelligence">
      <h3 className="home-tools-heading">{title}</h3>
      <div className="home-intelligence-switch">
        <div>
          <span className="home-intelligence-switch-label" id="home-essentials-switch-label">
            {polyglot.t("home_intelligence.switch")}
          </span>
          <p>{polyglot.t("home_intelligence.switch_description")}</p>
        </div>
        <Switch
          aria-labelledby="home-essentials-switch-label"
          checked={enabled}
          onChange={onToggleEnabled}
        />
      </div>
      {enabled && (
        <>
          <h4>{polyglot.t("home_intelligence.preferences")}</h4>
          <p>{polyglot.t("home_intelligence.preferences_note")}</p>
          <label>
            {polyglot.t("home_intelligence.focus")}{" "}
            <select
              value={activeFeedId}
              onChange={(event) => controls.setFeedId(event.target.value)}
            >
              <option value="">{polyglot.t("home_intelligence.all_sources")}</option>
              {sources.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {activeFeedId && (
            <PreferenceButtons
              controls={controls}
              id={activeFeedId}
              kind="sources"
              lessLabel={polyglot.t("home_intelligence.less")}
              moreLabel={polyglot.t("home_intelligence.more")}
            />
          )}
          <label>
            {polyglot.t("home_intelligence.category")}{" "}
            <select
              value={activeCategoryId}
              onChange={(event) => controls.setCategoryId(event.target.value)}
            >
              <option value="">{polyglot.t("home_intelligence.choose_category")}</option>
              {categories.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {activeCategoryId && (
            <PreferenceButtons
              controls={controls}
              id={activeCategoryId}
              kind="categories"
              lessLabel={polyglot.t("home_intelligence.less_category")}
              moreLabel={polyglot.t("home_intelligence.more_category")}
            />
          )}
          <div className="home-intelligence-actions">
            <button type="button" onClick={controls.reset}>
              {polyglot.t("home_intelligence.reset")}
            </button>
            <button disabled={!controls.canUndo} type="button" onClick={controls.undo}>
              {polyglot.t("home_intelligence.undo")}
            </button>
          </div>
          <SourceReview polyglot={polyglot} rows={sourceReview} />
        </>
      )}
      {personalizationNote && (
        <>
          <h4>{polyglot.t("home_page.personalization_info_label")}</h4>
          <p>{personalizationNote}</p>
        </>
      )}
    </section>
  )
}

export default HomeIntelligence

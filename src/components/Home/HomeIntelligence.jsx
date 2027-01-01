import { Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useRef } from "react"
import { flushSync } from "react-dom"

import useChoicesPlace from "@/hooks/useChoicesPlace"
import { catalogCategoriesState, catalogFeedsState } from "@/store/dataState"
import { listHomePreferences } from "@/utils/home-preferences"

import "./HomeIntelligence.css"

const PREFERENCE_TEXTS = {
  sources: {
    picker: "home_intelligence.source",
    choose: "home_intelligence.choose_source",
    more: "home_intelligence.more",
    less: "home_intelligence.less",
  },
  categories: {
    picker: "home_intelligence.category",
    choose: "home_intelligence.choose_category",
    more: "home_intelligence.more_category",
    less: "home_intelligence.less_category",
  },
}

/** Pick a source (or a category), then say more or less; pressing the pressed one takes it back. */
const PreferencePicker = ({ controls, kind, options, polyglot }) => {
  const texts = PREFERENCE_TEXTS[kind]
  const id = controls.picked[kind]
  const value = controls.preferences[kind][id] ?? 0
  const choice = (wanted, text) => (
    <button
      aria-pressed={value === wanted}
      type="button"
      onClick={() => controls.setPreference(kind, id, value === wanted ? 0 : wanted)}
    >
      {polyglot.t(text)}
    </button>
  )
  return (
    <>
      <label>
        {polyglot.t(texts.picker)}{" "}
        <select value={id} onChange={(event) => controls.pick(kind, event.target.value)}>
          <option value="">{polyglot.t(texts.choose)}</option>
          {options.map(([optionId, name]) => (
            <option key={optionId} value={optionId}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {id && (
        <div className="home-intelligence-actions">
          {choice(1, texts.more)}
          {choice(-1, texts.less)}
        </div>
      )}
    </>
  )
}

/**
 * Every choice kept on this device, so none works out of sight: one made weeks ago, or about a
 * source that is not in today's sample, can be read and cleared here.
 */
const SavedPreferences = ({ controls, polyglot }) => {
  const undoRef = useRef(/** @type {HTMLButtonElement | null} */ (null))
  const saved = listHomePreferences(controls.preferences, {
    sources: useStore(catalogFeedsState),
    categories: useStore(catalogCategoriesState),
  })
  // The pressed button leaves or turns off: focus goes on to Undo, which is on by then.
  const thenUndo = (change) => {
    flushSync(change)
    undoRef.current?.focus({ preventScroll: true })
  }
  return (
    <>
      {saved.length > 0 && (
        <>
          <h5 id="home-saved-preferences">{polyglot.t("home_intelligence.saved")}</h5>
          <ul aria-labelledby="home-saved-preferences" className="home-saved-preferences">
            {saved.map(({ id, kind, name, value }) => {
              const wantedId = `home-saved-${kind}-${id}`
              return (
                <li key={wantedId}>
                  <div>
                    <span>{name}</span>
                    <span className="home-saved-preference-wanted" id={wantedId}>
                      {polyglot.t(PREFERENCE_TEXTS[kind][value === 1 ? "more" : "less"])}
                    </span>
                  </div>
                  <button
                    aria-describedby={wantedId}
                    aria-label={polyglot.t("home_intelligence.clear_saved_item", { name })}
                    type="button"
                    onClick={() => thenUndo(() => controls.setPreference(kind, id, 0))}
                  >
                    {polyglot.t("home_intelligence.clear_saved")}
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <div className="home-intelligence-actions">
        <button
          disabled={!controls.canReset}
          type="button"
          onClick={() => thenUndo(controls.reset)}
        >
          {polyglot.t("home_intelligence.reset")}
        </button>
        <button ref={undoRef} disabled={!controls.canUndo} type="button" onClick={controls.undo}>
          {polyglot.t("home_intelligence.undo")}
        </button>
      </div>
    </>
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

/**
 * Essentials controls inside the Home tools sheet. State lives in useHomeEssentialsModel so the
 * section and these controls always agree; no scores are shown.
 */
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
  const place = useChoicesPlace()
  const title = polyglot.t("home_intelligence.title")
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
          <label>
            {polyglot.t("home_intelligence.focus")}{" "}
            <select
              value={controls.activeFeedId}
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
          <p>{polyglot.t("home_intelligence.focus_note")}</p>
          <h4>{polyglot.t("home_intelligence.preferences")}</h4>
          <p>
            {polyglot.t("home_intelligence.preferences_note")} {place}
          </p>
          <PreferencePicker
            controls={controls}
            kind="sources"
            options={sources}
            polyglot={polyglot}
          />
          <PreferencePicker
            controls={controls}
            kind="categories"
            options={categories}
            polyglot={polyglot}
          />
          <SavedPreferences controls={controls} polyglot={polyglot} />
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

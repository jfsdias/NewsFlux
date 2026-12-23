import { IconRobot } from "@arco-design/web-react/icon"
import { useId } from "react"

import useEssentialsBriefing from "@/hooks/useEssentialsBriefing"
import { aiTaskErrorMessageKey, shownErrorCode } from "@/utils/article-summary-errors"
import { resolveBriefingCitations } from "@/utils/essentials-briefing"
import { getEditorialTitle } from "@/utils/home-editorial-intelligence"

/**
 * Optional "Brief me" for the Essentials. Not rendered at all while AI is off, so Essentials stay
 * exactly as they are. Nothing is sent until the tap; each bullet cites the numbered Essentials it
 * is built from, and every citation opens that article.
 */
const EssentialsBriefing = ({ articleActivation, items, polyglot }) => {
  const briefing = useEssentialsBriefing(items)
  const headingId = useId()
  if (!briefing.available) {
    return null
  }
  const t = (key, options) => polyglot.t(`ai_tasks.${key}`, options)
  const { status } = briefing
  const loading = status === "loading"
  if (!briefing.visible && !loading) {
    return (
      <div className="home-briefing-start">
        <button
          className="home-briefing-action"
          type="button"
          onClick={() => void briefing.brief()}
        >
          <IconRobot aria-hidden="true" />
          <span>{t(briefing.hasCached ? "briefing_show" : "brief_me")}</span>
        </button>
        <p className="home-briefing-notice">{t("briefing_notice")}</p>
      </div>
    )
  }
  const bullets =
    status === "partial" ? resolveBriefingCitations(briefing.briefing?.bullets, items) : []
  const untitled = polyglot.t("article_card.untitled_article")
  return (
    <section
      aria-busy={loading || undefined}
      aria-labelledby={headingId}
      className="home-briefing"
      data-status={status}
    >
      <div className="home-briefing-head">
        <h3 className="home-briefing-title" id={headingId}>
          {t("briefing_title")}
        </h3>
        {!loading && (
          <button className="home-briefing-hide" type="button" onClick={briefing.hide}>
            {t("briefing_hide")}
          </button>
        )}
      </div>
      {loading && (
        <p aria-live="polite" className="home-briefing-status" role="status">
          {t("briefing_loading")}
        </p>
      )}
      {bullets.length > 0 && (
        <>
          <ul className="home-briefing-bullets">
            {bullets.map((bullet) => (
              <li key={bullet.key}>
                <p>{bullet.text}</p>
                <span className="home-briefing-sources">
                  <span className="home-briefing-sources-label">{t("briefing_sources")}</span>
                  {bullet.citations.map((item) => (
                    <a
                      key={item.entry.id}
                      {...articleActivation.getPrimaryLinkProps(item.entry)}
                      className="home-briefing-cite"
                      aria-label={t("briefing_cite_label", {
                        number: item.number,
                        title: getEditorialTitle(item.entry, untitled),
                      })}
                    >
                      <span aria-hidden="true">{item.number}</span>
                    </a>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <p className="home-briefing-meta">
            {t("briefing_provenance", { model: briefing.modelLabel ?? "" })}
          </p>
        </>
      )}
      {status === "insufficient" && (
        <p aria-live="polite" className="home-briefing-status" role="status">
          {t("briefing_insufficient")}
        </p>
      )}
      {status === "model_unavailable" && (
        <p aria-live="polite" className="home-briefing-status" role="status">
          {t("model_unavailable")}
        </p>
      )}
      {(status === "error" || status === "unavailable") && (
        <div className="home-briefing-failure">
          <p aria-live="polite" className="home-briefing-status" role="status">
            {status === "unavailable"
              ? t("briefing_unavailable")
              : polyglot.t(aiTaskErrorMessageKey(briefing.errorCode))}
            {shownErrorCode(briefing.errorCode) && (
              <span className="home-briefing-code">
                {" "}
                {polyglot.t("article_intelligence.error_code", { code: briefing.errorCode })}
              </span>
            )}
          </p>
          <button
            className="home-briefing-action"
            type="button"
            onClick={() => void briefing.brief()}
          >
            {t("retry")}
          </button>
        </div>
      )}
    </section>
  )
}

export default EssentialsBriefing

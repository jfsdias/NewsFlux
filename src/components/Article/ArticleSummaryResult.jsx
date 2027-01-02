import { IconRight } from "@arco-design/web-react/icon"
import { useEffect, useMemo, useState } from "react"

import { SECTION_RESPONSE_FIELDS } from "@/utils/article-intelligence-profile"
import {
  doesSummaryMatchStory,
  findArticleParagraphElement,
  loadStorySummarySnapshot,
  peekCachedStorySummarySnapshot,
} from "@/utils/summary-paragraphs"

const PointList = ({ onJumpToParagraph, points, polyglot, resolveTarget }) => (
  <ul>
    {points.map((point, index) => {
      const target = resolveTarget(point)
      if (!target || !onJumpToParagraph) {
        return <li key={`${point.paragraph_ids.join("-")}-${index}`}>{point.text}</li>
      }
      return (
        <li key={`${point.paragraph_ids.join("-")}-${index}`}>
          <span className="article-intelligence-summary__point">
            <span className="article-intelligence-summary__point-text">{point.text}</span>
            <button
              className="article-intelligence-summary__jump"
              type="button"
              aria-label={polyglot.t("article_intelligence.jump_to_paragraph", {
                point: point.text,
              })}
              onClick={() => onJumpToParagraph(target)}
            >
              <IconRight aria-hidden="true" />
            </button>
          </span>
        </li>
      )
    })}
  </ul>
)

const SECTION_TITLES = {
  key_points: "article_intelligence.key_points",
  facts: "article_intelligence.section_facts",
  implications: "article_intelligence.section_implications",
  actions: "article_intelligence.action_points",
  limitations: "article_intelligence.section_limitations",
}

const FALLBACK_NOT_USED_OUTCOMES = new Set([
  "NOT_AVAILABLE",
  "PAID_NOT_CONSENTED",
  "CROSS_PROVIDER_NOT_CONSENTED",
  "PROVIDER_UNVERIFIED",
  "DEADLINE",
  "FAILED",
])

// v3 only: say plainly when the fallback answered (and why), or why it was not used.
const FallbackNotice = ({ accountFailure, provenance, modelLabels, polyglot }) => {
  const label = (id) => modelLabels?.[id] ?? id
  if (provenance.fallback_used) {
    return (
      <p className="article-intelligence-summary__meta" role="status">
        {polyglot.t(
          `article_intelligence.fallback_used_${accountFailure ?? provenance.fallback_reason}`,
          {
            primary: label(provenance.primary_model_id),
            fallback: label(provenance.fallback_model_id),
          },
        )}
      </p>
    )
  }
  if (provenance.fallback_model_id && FALLBACK_NOT_USED_OUTCOMES.has(provenance.fallback_outcome)) {
    return (
      <p className="article-intelligence-summary__meta" role="status">
        {polyglot.t(`article_intelligence.fallback_outcome_${provenance.fallback_outcome}`, {
          fallback: label(provenance.fallback_model_id),
        })}
      </p>
    )
  }
  return null
}

/**
 * @param {{
 *   accountFailure?: string | null,
 *   entry?: import("@/app-types").Entry | null,
 *   getArticleBody?: (() => Element | null) | null,
 *   modelLabel?: string | null,
 *   modelLabels?: Record<string, string> | null,
 *   onJumpToParagraph?: ((target: HTMLElement) => void) | null,
 *   polyglot: import("@/app-types").Polyglot,
 *   summary: Record<string, any>,
 *   userId?: number | null,
 * }} props
 */
const ArticleSummaryResult = ({
  accountFailure,
  entry = null,
  getArticleBody = null,
  modelLabel,
  modelLabels,
  onJumpToParagraph = null,
  polyglot,
  summary,
  userId = null,
}) => {
  const isV3 = summary.schema_version === "3"
  const isV2 = summary.schema_version === "2" || isV3
  const sections = isV2
    ? summary.profile.sections.filter((section) => section !== "summary")
    : ["key_points", ...(summary.action_points.length > 0 ? ["actions"] : [])]
  const { provenance } = summary
  const writer = isV3
    ? (modelLabels?.[provenance.effective_model_id] ?? provenance.effective_model_id ?? modelLabel)
    : (modelLabel ?? provenance.model_id ?? provenance.deployment_id)

  const snapshotInput = useMemo(() => {
    if (
      !onJumpToParagraph ||
      !getArticleBody ||
      !entry ||
      !Number.isSafeInteger(entry.id) ||
      entry.id <= 0 ||
      userId === null ||
      !Number.isSafeInteger(userId) ||
      userId <= 0 ||
      typeof entry.content !== "string"
    ) {
      return null
    }
    return {
      entryId: entry.id,
      userId,
      title: entry.title ?? "",
      contentHtml: entry.content,
    }
  }, [entry, getArticleBody, onJumpToParagraph, userId])

  const snapshotKey = snapshotInput
    ? JSON.stringify([
        snapshotInput.entryId,
        snapshotInput.userId,
        snapshotInput.title,
        snapshotInput.contentHtml,
      ])
    : null
  const cachedSnapshot = snapshotInput ? peekCachedStorySummarySnapshot(snapshotInput) : undefined
  const [resolvedState, setResolvedState] = useState(
    /** @type {{ key: string | null, snapshot: import("@/utils/summary-paragraphs").StorySummarySnapshot | null }} */ ({
      key: null,
      snapshot: null,
    }),
  )

  useEffect(() => {
    if (!snapshotInput || !snapshotKey || cachedSnapshot !== undefined) {
      return
    }
    let active = true
    const resolveSnapshot = async () => {
      const loaded = await loadStorySummarySnapshot(snapshotInput)
      if (active) {
        setResolvedState({ key: snapshotKey, snapshot: loaded })
      }
    }
    void resolveSnapshot()
    return () => {
      active = false
    }
  }, [cachedSnapshot, snapshotInput, snapshotKey])

  const snapshot =
    cachedSnapshot === undefined
      ? resolvedState.key === snapshotKey
        ? resolvedState.snapshot
        : null
      : cachedSnapshot

  const canResolveTargets = Boolean(
    snapshot &&
    onJumpToParagraph &&
    getArticleBody &&
    doesSummaryMatchStory(summary, snapshot.contentFingerprint),
  )
  const articleBody = canResolveTargets && getArticleBody ? getArticleBody() : null
  const resolveTarget = (point) => {
    if (!canResolveTargets || !articleBody || !snapshot) {
      return null
    }
    return findArticleParagraphElement(articleBody, snapshot.paragraphs, point?.paragraph_ids?.[0])
  }

  return (
    <div className="article-intelligence-summary__result">
      <p>{summary.summary}</p>
      {sections.map((section) => {
        const points = summary[SECTION_RESPONSE_FIELDS[section]] ?? []
        return points.length > 0 ? (
          <div key={section}>
            <h3>{polyglot.t(SECTION_TITLES[section])}</h3>
            <PointList
              points={points}
              polyglot={polyglot}
              resolveTarget={resolveTarget}
              onJumpToParagraph={onJumpToParagraph}
            />
          </div>
        ) : null
      })}
      {(summary.status === "partial" || summary.content_scope !== "full") && (
        <p className="article-intelligence-summary__status" role="status">
          {polyglot.t("article_intelligence.partial_content")}
        </p>
      )}
      {summary.limitations.length > 0 && (
        <>
          <h3>{polyglot.t("article_intelligence.limitations")}</h3>
          <ul>
            {summary.limitations.map((limitation, index) => (
              <li key={`${index}-${limitation.slice(0, 24)}`}>{limitation}</li>
            ))}
          </ul>
        </>
      )}
      <p className="article-intelligence-summary__meta">
        {writer
          ? polyglot.t("article_intelligence.provenance_line", { model: writer })
          : polyglot.t("article_intelligence.provenance_line_unnamed")}
      </p>
      {isV3 && (
        <FallbackNotice
          accountFailure={accountFailure}
          modelLabels={modelLabels}
          polyglot={polyglot}
          provenance={provenance}
        />
      )}
    </div>
  )
}

export default ArticleSummaryResult

import { IconDown, IconUp } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useId, useMemo, useRef, useState } from "react"

import SourceChip from "./HomeSourceChip"

import useHomeCoverageSplit from "@/hooks/useHomeCoverageSplit"
import useSourceNames from "@/hooks/useHomeSourceNames"
import { settingsState } from "@/store/settingsState"
import { generateRelativeTime } from "@/utils/date"
import { describeHomeCoverage } from "@/utils/home-coverage"
import { getEditorialTitle } from "@/utils/home-editorial-intelligence"

import "./HomeCoverage.css"

/**
 * The coverage of one grouped Home story: the collapsed label ("{s} sources · {a} articles", or
 * "{a} copies" when every member is from one source) and the disclosure that explains why the
 * articles are grouped and lists every member — source, full title, relative time, read state —
 * each one tappable to open the article, each non-representative one with "Show separately" to
 * split it out for the session (Undo toast included). Shared by Essentials and the other Home
 * rows, so a group reads the same wherever Home shows it.
 *
 * `entry` is the row's own article (the group's representative), `others` the articles Home hid
 * under it. Pure rendering of the coverage metadata: no ranking, no matcher, no writes.
 */
const HomeCoverage = ({ articleActivation, entry, others, polyglot, reason, variant = "row" }) => {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const triggerRef = useRef(null)
  const resolveSource = useSourceNames()
  const splitEntry = useHomeCoverageSplit()
  const { removeDuplicates, showDetailedRelativeTime } = useStore(settingsState, {
    keys: ["removeDuplicates", "showDetailedRelativeTime"],
  })
  const members = useMemo(() => [entry, ...(others ?? [])], [entry, others])
  const coverage = useMemo(
    () =>
      describeHomeCoverage(
        { entries: members, reason: reason ?? null },
        {
          representativeId: entry?.id,
          resolveSource,
          duplicateOption: removeDuplicates,
        },
      ),
    [members, reason, entry?.id, resolveSource, removeDuplicates],
  )
  const entryById = useMemo(() => {
    const map = new Map()
    for (const item of members) {
      if (item != null && !map.has(String(item.id))) {
        map.set(String(item.id), item)
      }
    }
    return map
  }, [members])

  if (!others || others.length === 0) {
    return null
  }

  const { feed, name } = resolveSource(entry)
  const label =
    coverage.sourceCount > 1
      ? `${polyglot.t("home_page.coverage_sources", { smart_count: coverage.sourceCount })} · ${polyglot.t("home_page.coverage_articles", { smart_count: coverage.articleCount })}`
      : polyglot.t("home_page.coverage_copies", { smart_count: coverage.articleCount })
  // The accessible name carries the same facts as the visible label (plus the source chip on
  // Essentials) and says what the button does, instead of a legacy "N more articles".
  const toggleLabelKey =
    variant === "essentials"
      ? open
        ? "home_page.essentials_coverage_toggle_hide"
        : "home_page.essentials_coverage_toggle_show"
      : open
        ? "home_page.coverage_toggle_hide"
        : "home_page.coverage_toggle_show"
  const toggleLabel = polyglot.t(
    toggleLabelKey,
    variant === "essentials" ? { source: name, coverage: label } : { coverage: label },
  )
  const explanation =
    coverage.evidence === "duplicate"
      ? polyglot.t("home_page.coverage_evidence_duplicate")
      : coverage.evidence === "mixed"
        ? polyglot.t("home_page.coverage_evidence_mixed")
        : polyglot.t("home_page.coverage_evidence_headline")
  const settingNote =
    coverage.evidence === "duplicate" && removeDuplicates !== "none"
      ? polyglot.t("home_page.coverage_duplicate_setting_note")
      : null

  const handleToggle = () => {
    const next = !open
    setOpen(next)
    if (!next) {
      // Closing the disclosure returns focus to its trigger.
      requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }

  const trigger =
    variant === "essentials" ? (
      <button
        ref={triggerRef}
        aria-controls={listId}
        aria-expanded={open}
        aria-label={toggleLabel}
        className="home-essentials-sources"
        type="button"
        onClick={handleToggle}
      >
        <SourceChip feed={feed} name={name} />
        <span className="home-essentials-plus">
          {label}
          {open ? <IconUp aria-hidden="true" /> : <IconDown aria-hidden="true" />}
        </span>
      </button>
    ) : (
      <button
        ref={triggerRef}
        aria-controls={listId}
        aria-expanded={open}
        aria-label={toggleLabel}
        className="home-other-sources-toggle"
        type="button"
        onClick={handleToggle}
      >
        {label}
        {open ? <IconUp aria-hidden="true" /> : <IconDown aria-hidden="true" />}
      </button>
    )

  return (
    <>
      {trigger}
      {open && (
        <div className="home-coverage-panel" id={listId}>
          <p className="home-essentials-grouped">
            {explanation}
            {settingNote && <span className="home-coverage-setting-note"> {settingNote}</span>}
          </p>
          <ul className="home-essentials-others home-coverage-members">
            {coverage.members.map((member) => {
              const memberEntry = entryById.get(String(member.entryId))
              if (!memberEntry) {
                return null
              }
              const memberSource = resolveSource(memberEntry)
              const isUnread = memberEntry.status === "unread"
              const title = getEditorialTitle(
                memberEntry,
                polyglot.t("article_card.untitled_article"),
              )
              return (
                <li
                  key={member.entryId}
                  className={`home-coverage-member ${isUnread ? "unread" : "read"}`}
                >
                  <a
                    {...articleActivation.getPrimaryLinkProps(memberEntry)}
                    className="home-coverage-member-link"
                    aria-label={
                      isUnread
                        ? polyglot.t("article_card.unread_article_aria_label", { title })
                        : title
                    }
                  >
                    <span className="home-coverage-member-meta">
                      <SourceChip feed={memberSource.feed} name={member.sourceLabel} />
                      <time
                        className="home-coverage-member-time"
                        dateTime={member.publishedAt ?? undefined}
                      >
                        {generateRelativeTime(member.publishedAt, showDetailedRelativeTime)}
                      </time>
                    </span>
                    <span className="home-essentials-other-title home-coverage-member-title">
                      {title}
                    </span>
                  </a>
                  {!member.isRepresentative && (
                    <button
                      className="home-coverage-split"
                      type="button"
                      onClick={() => splitEntry(member.entryId)}
                    >
                      {polyglot.t("home_page.coverage_show_separately")}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </>
  )
}

export default HomeCoverage

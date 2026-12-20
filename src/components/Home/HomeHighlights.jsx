import { useStore } from "@nanostores/react"
import { useId } from "react"

import HomeHighlightCard from "./HomeHighlightCard"
import HomeOtherSources from "./HomeOtherSources"

import ArticleCard from "@/components/Article/ArticleCard"
import ArticleEntry from "@/components/Article/ArticleEntry"
import { polyglotState } from "@/hooks/useLanguage"

/**
 * One highlight card (the lead story) followed by the secondary stories as compact rows, under a
 * visible "Highlights" heading styled like Essentials, the category lanes and Latest.
 */
const HomeHighlights = ({ articleActivation, entries, highlightIds, observeRead, othersById }) => {
  const { polyglot } = useStore(polyglotState)
  const headingId = useId()
  // Resolve each ID in place: a vacant slot never promotes a surviving Secondary.
  const entryById = new Map()
  for (const entry of entries) {
    if (!entryById.has(entry.id)) {
      entryById.set(entry.id, entry)
    }
  }
  const seen = new Set()
  const [primary, ...secondaries] = highlightIds.map((id) => {
    const entry = id == null || seen.has(id) ? null : entryById.get(id)
    if (entry) {
      seen.add(id)
    }
    return entry ?? null
  })
  const secondaryEntries = secondaries.filter(Boolean)

  if (!primary && secondaryEntries.length === 0) {
    return null
  }

  return (
    <section aria-labelledby={headingId} className="home-highlights">
      <div className="home-section-head">
        <h2 className="home-section-heading" id={headingId}>
          {polyglot.t("home_page.section_highlights")}
        </h2>
      </div>
      {primary && (
        <div className="home-highlight-slot home-highlight-slot-primary">
          <HomeHighlightCard
            articleActivation={articleActivation}
            entry={primary}
            observeRead={observeRead}
            slot="primary"
          />
          <HomeOtherSources
            articleActivation={articleActivation}
            entry={primary}
            others={othersById?.get(primary.id)}
            polyglot={polyglot}
          />
        </div>
      )}
      {secondaryEntries.length > 0 && (
        <ul className="home-compact-rows home-rows home-highlight-secondaries">
          {secondaryEntries.map((entry) => (
            <li key={entry.id} className="home-row">
              <ArticleEntry
                compactRow
                articleActivation={articleActivation}
                entry={entry}
                layout="column"
                observeRead={observeRead}
                presenter={ArticleCard}
              />
              <HomeOtherSources
                articleActivation={articleActivation}
                entry={entry}
                others={othersById?.get(entry.id)}
                polyglot={polyglot}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default HomeHighlights

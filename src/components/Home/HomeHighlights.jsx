import { useStore } from "@nanostores/react"

import HomeHighlightCard from "./HomeHighlightCard"
import HomeOtherSources from "./HomeOtherSources"

import ArticleCard from "@/components/Article/ArticleCard"
import ArticleEntry from "@/components/Article/ArticleEntry"
import { polyglotState } from "@/hooks/useLanguage"

/**
 * One highlight card (the lead story) followed by the secondary stories as compact rows. The
 * heading stays in the accessibility tree and the E2E contract but is not shown: the card is the
 * first thing the eye lands on after Essentials.
 */
const HomeHighlights = ({ articleActivation, entries, highlightIds, observeRead, othersById }) => {
  const { polyglot } = useStore(polyglotState)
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
    <section aria-label={polyglot.t("home_page.section_highlights")} className="home-highlights">
      <h2 className="a11y-visually-hidden">{polyglot.t("home_page.section_highlights")}</h2>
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

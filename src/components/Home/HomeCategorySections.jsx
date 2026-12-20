import { IconRight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useMemo } from "react"
import { Link } from "react-router"

import HomeOtherSources from "./HomeOtherSources"

import ArticleCard from "@/components/Article/ArticleCard"
import ArticleEntry from "@/components/Article/ArticleEntry"
import { polyglotState } from "@/hooks/useLanguage"
import formatCategoryDisplayName from "@/utils/category-display-name"

const HomeCategorySection = ({ articleActivation, entries, lane, observeRead, othersById }) => {
  const { polyglot } = useStore(polyglotState)
  const entryById = useMemo(
    () => new Map(entries.map((entry) => [String(entry.id), entry])),
    [entries],
  )
  const sectionEntries = lane.entryIds.map((id) => entryById.get(String(id))).filter(Boolean)

  if (sectionEntries.length === 0) {
    return null
  }

  const headingId = `home-category-${lane.categoryId}-heading`
  const displayCategoryTitle = formatCategoryDisplayName({
    id: lane.categoryId,
    title: lane.categoryTitle,
  })

  return (
    <section
      className="home-article-section home-category-section"
      data-category-id={lane.categoryId}
      aria-label={polyglot.t("home_page.category_section_label", {
        category: displayCategoryTitle,
      })}
    >
      <div className="home-section-head">
        <h2 className="home-section-heading" id={headingId}>
          {displayCategoryTitle}
        </h2>
        <Link
          aria-label={polyglot.t("home_page.see_all_label", { category: displayCategoryTitle })}
          className="home-see-all"
          to={`/category/${lane.categoryId}`}
        >
          {polyglot.t("home_page.see_all")}
          <IconRight aria-hidden="true" />
        </Link>
      </div>
      <ul className="home-compact-rows home-rows home-tiles">
        {sectionEntries.map((entry) => (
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
    </section>
  )
}

const HomeCategorySections = ({
  articleActivation,
  categoryLanes,
  entries,
  observeRead,
  othersById,
}) =>
  categoryLanes.map((lane) => (
    <HomeCategorySection
      key={lane.categoryId}
      articleActivation={articleActivation}
      entries={entries}
      lane={lane}
      observeRead={observeRead}
      othersById={othersById}
    />
  ))

export default HomeCategorySections

import { IconCalendar, IconClose } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import useDateLabels from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import { contentState, setFilterDate } from "@/store/contentState"
import { activeSmartViewState } from "@/store/smartViewsState"
import { isArticleListDateFilterActive } from "@/utils/article-list-filter-scope"

// Says that the list is cut by date, and undoes it with one tap. On a phone the filter lives inside
// the list's More menu, so without this a short list gives no reason. An open view already shows
// its date among its own chips.
const ActiveDateFilter = () => {
  const { polyglot } = useStore(polyglotState)
  const { filterDate, infoFrom } = useStore(contentState, { keys: ["filterDate", "infoFrom"] })
  const activeView = useStore(activeSmartViewState)
  const { formatListDate } = useDateLabels()

  if (!filterDate || activeView || !isArticleListDateFilterActive({ from: infoFrom, filterDate })) {
    return null
  }

  const label = formatListDate(filterDate, { short: true })

  return (
    <button
      aria-label={polyglot.t("search.remove_date_filter", { date: label })}
      className="active-date-filter"
      type="button"
      onClick={() => setFilterDate(null)}
    >
      <IconCalendar aria-hidden="true" />
      <span>{label}</span>
      <IconClose aria-hidden="true" className="active-date-filter__remove" />
    </button>
  )
}

export default ActiveDateFilter

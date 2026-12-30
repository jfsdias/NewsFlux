import { IconClose, IconSearch } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"
import { activeSmartViewState } from "@/store/smartViewsState"

/**
 * Says what the list was searched for, beside the date filter's pill (ActiveDateFilter). Its words
 * open the search with them inside, its cross ends it. Long words are cut on the screen only. An
 * open view already shows them among its own chips.
 */
const ActiveSearchFilter = ({ onClear, onOpen }) => {
  const { polyglot } = useStore(polyglotState)
  const { filterString: query } = useStore(contentState, { keys: ["filterString"] })
  const activeView = useStore(activeSmartViewState)

  if (!query || activeView) {
    return null
  }

  return (
    <span className="active-date-filter active-search-filter">
      <button
        aria-label={polyglot.t("search.active_query", { query })}
        className="active-search-filter__words"
        type="button"
        onClick={onOpen}
      >
        <IconSearch aria-hidden="true" />
        <span>{query}</span>
      </button>
      <button
        aria-label={polyglot.t("search.clear_query", { query })}
        className="active-search-filter__clear"
        type="button"
        onClick={onClear}
      >
        <IconClose aria-hidden="true" className="active-date-filter__remove" />
      </button>
    </span>
  )
}

export default ActiveSearchFilter

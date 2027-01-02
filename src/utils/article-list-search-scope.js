const ID_SCOPED_SOURCES = new Set(["category", "feed"])

// The search scope is the place only (source, folder, All…): a change of status is not a change of
// place, so it never throws the query away.
const getCanonicalScope = ({ from, id }) => ({
  from: from ?? "all",
  id: ID_SCOPED_SOURCES.has(from) ? String(id ?? "") : "",
})

export const createArticleListSearchScopeKey = (scope) => {
  const canonicalScope = getCanonicalScope(scope)
  return JSON.stringify([canonicalScope.from, canonicalScope.id])
}

export const reconcileArticleListSearchScope = ({ previousScope, nextScope, filterString }) => {
  const scopeChanged =
    createArticleListSearchScopeKey(previousScope) !== createArticleListSearchScopeKey(nextScope)
  const isHomeSearchHandoff =
    previousScope.from === "home" && nextScope.from === "all" && Boolean(filterString)

  return {
    scopeChanged,
    filterString: scopeChanged && !isHomeSearchHandoff ? "" : (filterString ?? ""),
  }
}

export const resolveArticleListSearchInputValue = ({
  activeQuery,
  activeScopeKey,
  draftQuery,
  draftScopeKey,
  draftValue,
}) => {
  if (activeScopeKey !== draftScopeKey || activeQuery !== draftQuery) {
    return activeQuery
  }

  return draftValue
}

// Label of the control that shows or hides the duplicates grouped under a story, pluralized by
// the locale ("Show 1 duplicate", "Show 2 duplicates").
const getDuplicateToggleLabel = (polyglot, { hidden, expanded }) =>
  polyglot.t(expanded ? "article_list.hide_duplicates" : "article_list.show_duplicates", {
    smart_count: hidden,
  })

export default getDuplicateToggleLabel

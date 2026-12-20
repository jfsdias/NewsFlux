import HomeCoverage from "./HomeCoverage"

/**
 * The coverage of a Home row whose story other articles also ran (other sources or copies): the
 * collapsed label with the honest counts and, expanded, why the articles are grouped and every
 * member — source, full title, relative time and read state — one tap away, as in Essentials.
 */
const HomeOtherSources = ({ articleActivation, entry, others, polyglot }) => {
  if (!others || others.length === 0) {
    return null
  }
  return (
    <div className="home-other-sources">
      <HomeCoverage
        articleActivation={articleActivation}
        entry={entry}
        others={others}
        polyglot={polyglot}
        reason={null}
        variant="row"
      />
    </div>
  )
}

export default HomeOtherSources

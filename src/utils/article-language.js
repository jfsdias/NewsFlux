// Miniflux entries carry no language, but hyphenation (`hyphens: auto`) needs a correct `lang`: a wrong
// one breaks words in the wrong places. This guesses a primary language subtag from common function words
// and answers null unless one language clearly wins, in which case the reader inherits the page language
// and does not hyphenate.
const STOP_WORDS = {
  en: "the and of to in is that for with as are was this by be from at or not have it an which but their".split(
    " ",
  ),
  pt: "o a os as de do da dos das e em um uma para com não que se por mais como mas foi ao nos na no são ou também seu sua".split(
    " ",
  ),
  es: "el la los las de del y en un una para con no que se por más como pero fue al es son también su sus lo".split(
    " ",
  ),
  fr: "le la les des du de et en un une pour avec ne pas que qui se sur par plus comme mais est sont aussi son ses au".split(
    " ",
  ),
  de: "der die das und ist von zu den mit sich des auf für nicht ein eine dem im auch als an es sind wird bei".split(
    " ",
  ),
  it: "il lo la i gli le di del della e in un una per con non che si da più come ma è sono anche suo sua al nel".split(
    " ",
  ),
}

const SAMPLE_WORDS = 400
const MIN_HITS = 12
const MIN_LEAD = 1.5

const stripMarkup = (html) =>
  html
    .replaceAll(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replaceAll(/<[^>]*>/g, " ")
    .replaceAll(/&[#\w]+;/g, " ")

const detectArticleLanguage = (text) => {
  if (typeof text !== "string" || text === "") {
    return null
  }
  const words = stripMarkup(text.slice(0, 12_000))
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .slice(0, SAMPLE_WORDS)
  const scores = Object.entries(STOP_WORDS)
    .map(([language, list]) => {
      const set = new Set(list)
      return [language, words.reduce((total, word) => total + (set.has(word) ? 1 : 0), 0)]
    })
    .toSorted((a, b) => b[1] - a[1])
  const [best, runnerUp] = scores
  if (best[1] < MIN_HITS || best[1] < runnerUp[1] * MIN_LEAD) {
    return null
  }
  return best[0]
}

export default detectArticleLanguage

// Feed-triage UI copy in PT-BR, EN and ES. The shipped interface is en-US (the only locale file
// the app loads), so the list uses the "en-US" bucket today; the pt-BR and es-ES buckets are the
// reviewed translations of the same keys, kept in lockstep (see strings.test.js) so the
// triage copy is ready for every supported feed language. No string mentions a time of day.

export const FEED_TRIAGE_LOCALES = Object.freeze(["pt-BR", "en-US", "es-ES"])

export const FEED_TRIAGE_STRINGS = Object.freeze({
  "pt-BR": Object.freeze({
    badge_label: "Caça-clique?",
    tooltip_title: "Sinais de caça-clique",
    repeated_toggle: "+%{count} repetidas",
    repeated_hide: "Recolher repetidas",
    not_clickbait: "Não é caça-clique",
    signals: Object.freeze({
      curiosity_lexicon: "Isca de curiosidade",
      question_in_title: "Pergunta no título",
      list_number_start: "Lista numerada no início",
      deictic_no_referent: "Pronome sem referente",
      superlative_emotion: "Superlativo ou apelo emocional",
      uppercase_ratio: "Muita caixa alta",
      title_length_outlier: "Título muito curto ou longo",
      ends_with_colon_or_ellipsis: "Título termina em dois pontos ou reticências",
      keyword_stuffing: "Palavras repetidas no título",
      low_title_lead_overlap: "Título não bate com o conteúdo",
      short_body: "Conteúdo muito curto",
      llm: "Revisão por LLM",
      owner: "Sua marcação",
    }),
  }),
  "en-US": Object.freeze({
    badge_label: "Clickbait?",
    tooltip_title: "Clickbait signals",
    repeated_toggle: "+%{count} repeats",
    repeated_hide: "Collapse repeats",
    not_clickbait: "Not clickbait",
    signals: Object.freeze({
      curiosity_lexicon: "Curiosity gap",
      question_in_title: "Question in the title",
      list_number_start: "List number at the start",
      deictic_no_referent: "Pronoun without a referent",
      superlative_emotion: "Superlative or emotional appeal",
      uppercase_ratio: "Too much uppercase",
      title_length_outlier: "Title too short or too long",
      ends_with_colon_or_ellipsis: "Title ends with a colon or ellipsis",
      keyword_stuffing: "Repeated words in the title",
      low_title_lead_overlap: "Title does not match the body",
      short_body: "Very short body",
      llm: "LLM review",
      owner: "Your mark",
    }),
  }),
  "es-ES": Object.freeze({
    badge_label: "¿Clickbait?",
    tooltip_title: "Señales de clickbait",
    repeated_toggle: "+%{count} repetidas",
    repeated_hide: "Contraer repetidas",
    not_clickbait: "No es clickbait",
    signals: Object.freeze({
      curiosity_lexicon: "Gancho de curiosidad",
      question_in_title: "Pregunta en el título",
      list_number_start: "Lista numerada al inicio",
      deictic_no_referent: "Pronombre sin referente",
      superlative_emotion: "Superlativo o llamada emocional",
      uppercase_ratio: "Demasiadas mayúsculas",
      title_length_outlier: "Título muy corto o muy largo",
      ends_with_colon_or_ellipsis: "El título termina en dos puntos o puntos suspensivos",
      keyword_stuffing: "Palabras repetidas en el título",
      low_title_lead_overlap: "El título no coincide con el cuerpo",
      short_body: "Cuerpo muy corto",
      llm: "Revisión por LLM",
      owner: "Tu marca",
    }),
  }),
})

const resolveLocale = (locale) =>
  FEED_TRIAGE_LOCALES.includes(locale)
    ? locale
    : locale?.startsWith("es")
      ? "es-ES"
      : locale?.startsWith("pt")
        ? "pt-BR"
        : "en-US"

/**
 * One feed-triage string. `key` is a top-level key ("badge_label") or "signals.<feature>";
 * `%{name}` placeholders are interpolated from `params`.
 */
export const feedTriageT = (key, { locale = "en-US", params = {} } = {}) => {
  const strings = FEED_TRIAGE_STRINGS[resolveLocale(locale)]
  const value = key.startsWith("signals.")
    ? strings.signals[key.slice("signals.".length)]
    : strings[key]
  const template = typeof value === "string" ? value : key
  return template.replaceAll(/%\{(\w+)\}/gu, (match, name) => String(params[name] ?? match))
}

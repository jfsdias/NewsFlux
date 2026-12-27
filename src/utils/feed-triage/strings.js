// Feed-triage UI copy in PT-BR, EN and ES. The shipped interface is en-US (the only locale file
// the app loads), so the list uses the "en-US" bucket today; the pt-BR and es-ES buckets are the
// reviewed translations of the same keys, kept in lockstep (see strings.test.js) so the
// triage copy is ready for every supported feed language. No string mentions a time of day.

export const FEED_TRIAGE_LOCALES = Object.freeze(["pt-BR", "en-US", "es-ES"])

export const FEED_TRIAGE_STRINGS = Object.freeze({
  "pt-BR": Object.freeze({
    repeated_toggle: "+%{count} repetidas",
    repeated_hide: "Recolher repetidas",
  }),
  "en-US": Object.freeze({
    repeated_toggle: "+%{count} repeats",
    repeated_hide: "Collapse repeats",
  }),
  "es-ES": Object.freeze({
    repeated_toggle: "+%{count} repetidas",
    repeated_hide: "Contraer repetidas",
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
 * One feed-triage string. `key` is a top-level key ("repeated_toggle"); `%{name}` placeholders
 * are interpolated from `params`.
 */
export const feedTriageT = (key, { locale = "en-US", params = {} } = {}) => {
  const strings = FEED_TRIAGE_STRINGS[resolveLocale(locale)]
  const value = strings[key]
  const template = typeof value === "string" ? value : key
  return template.replaceAll(/%\{(\w+)\}/gu, (match, name) => String(params[name] ?? match))
}

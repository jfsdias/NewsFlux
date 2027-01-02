import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// One word for each thing (the table in DESIGN.md, "Words"). A locale VALUE with a word the table
// refuses fails here, unless its key is listed below with the reason. Keys and %{tokens} are not
// prose and are not scanned.

const readLocale = (name) =>
  JSON.parse(readFileSync(new URL(`../locales/${name}.json`, import.meta.url), "utf8"))

const flatten = (object, prefix = "", out = {}) => {
  for (const [key, value] of Object.entries(object)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === "object") {
      flatten(value, path, out)
    } else {
      out[path] = value
    }
  }
  return out
}

const FORBIDDEN = {
  "en-US": {
    article: /\barticles?\b/i,
    entry: /\b(?:entry|entries)\b/i,
    item: /\bitems?\b/i,
    category: /\bcategor(?:y|ies)\b/i,
    feed: /\bfeeds?\b(?! address)/i,
    provider: /\bproviders?\b/i,
    link: /\b(?:source|original|external) links?\b/i,
    website: /\bwebsites?\b/i,
    content: /\b(?:original|fetched) content\b|\bfetch(?:ed|ing)? content\b/i,
    miniflux: /\bminiflux\b/i,
    gateway: /\b(?:litellm|gateway)\b/i,
    operator: /\boperator\b/i,
    instance: /\b(?:instance|snapshot)s?\b/i,
    reactflux: /reactflux/i,
    saved: /\b(?:un)?star(?:s|red|ring)?\b|\bfavou?rites?\b|\bbookmarks?\b/i,
    inbox: /\binbox\b/i,
  },
  "pt-BR": {
    article: /(?<!\p{L})artigos?(?!\p{L})/iu,
    story: /(?<!\p{L})(?:hist[óo]rias?|mat[ée]rias?)(?!\p{L})/iu,
    entry: /(?<!\p{L})entradas?(?!\p{L})/iu,
    item: /(?<!\p{L})(?:item|itens)(?!\p{L})/iu,
    category: /(?<!\p{L})categorias?(?!\p{L})/iu,
    feed: /(?<!endereços? d[eo] )(?<!\p{L})feeds?(?!\p{L})/iu,
    provider: /(?<!\p{L})provedor(?:es)?(?!\p{L})/iu,
    link: /(?<!\p{L})links? (?:original|externo|da fonte)(?!\p{L})/iu,
    website: /(?<!\p{L})website/iu,
    content: /conteúdo original/iu,
    miniflux: /miniflux/iu,
    gateway: /(?<!\p{L})(?:litellm|gateway)(?!\p{L})/iu,
    operator: /(?<!\p{L})operador(?:es)?(?!\p{L})/iu,
    instance: /(?<!\p{L})(?:instâncias?|snapshots?)(?!\p{L})/iu,
    reactflux: /reactflux/iu,
    saved: /(?<!\p{L})(?:favorit|estrel)\p{L}*/iu,
    inbox: /caixa de entrada|(?<!\p{L})inbox(?!\p{L})/iu,
    shortcut: /(?<!\p{L})shortcuts?(?!\p{L})/iu,
    // A story is "notícia": unread ones are "não lidas" and the saved ones "Salvas".
    masculine:
      /(?<!\p{L})não lidos?(?!\p{L})|^salvos|dos salvos|^marcar(?: todos)? como (?:não )?lidos?|^marcado como|^mais (?:antigos|novos) (?:primeiro|que)/iu,
  },
}

const keys = (prefix, names) => names.split(" ").map((name) => `${prefix}.${name}`)

// Each exception: the words allowed, the keys (a trailing "*" takes every key under it), and why.
const EXCEPTIONS = [
  {
    locales: ["en-US"],
    words: ["article"],
    reason: "article = the text of the open story, how it looks, or what is done with that text",
    keys: [
      ...keys(
        "ai_tasks",
        "error_same_language error_unsupported_language model_unavailable translation_insufficient translation_partial translation_paused translation_rest_loading translation_rest_missing",
      ),
      ...keys(
        "appearance",
        "article_width_description article_width_label edge_to_edge_images_description font_family_description font_family_label font_size_description reader_line_height_description reader_theme_description section_article_view",
      ),
      ...keys(
        "article_intelligence",
        "device_provenance device_provenance_unnamed device_ready device_ready_no_address engine_shortcut_note error error_stale fallback_allow_cross_provider fallback_operator guide_limits guide_model_body guide_sample_title guide_test_sent insufficient language_original language_server_note litellm_external_consent litellm_migration_consent_external model_unavailable_error notice_article_sent partial_content preference_note sections_description settings_section shortcut_transfer_notice title transfer_notice",
      ),
      ...keys("reader_chrome", "listen_player optimized_description"),
      "morning_edition.summary_read",
      "similarity_profile.description",
    ],
  },
  {
    locales: ["en-US", "pt-BR"],
    words: ["provider"],
    reason: "the company that runs an AI model, not who publishes the news",
    keys: [
      ...keys("ai_tasks", "error_key_refused error_no_credit"),
      ...keys(
        "article_intelligence",
        "error_key_refused error_no_credit fallback_allow_cross_provider fallback_description fallback_outcome_CROSS_PROVIDER_NOT_CONSENTED fallback_outcome_PROVIDER_UNVERIFIED fallback_used_MODEL_KEY_REFUSED notice_article_sent preference_note unavailable_reason_PRIMARY_RATE_LIMITED unavailable_reason_PRIMARY_UPSTREAM_UNAVAILABLE",
      ),
      "similarity_profile.seal_hosted",
    ],
  },
  {
    locales: ["en-US", "pt-BR"],
    words: ["gateway", "provider"],
    reason: "the administrator's section, the only place for LiteLLM and gateway words",
    keys: ["article_intelligence.litellm_*"],
  },
  {
    locales: ["en-US", "pt-BR"],
    words: ["miniflux"],
    reason: "the sign-in page, About, Miniflux settings, the API key texts and its version message",
    keys: [
      ...keys(
        "login",
        "miniflux_official_website api_key_consent_label api_key_consent_required api_key_migration_description api_key_provisioning_error",
      ),
      ...keys(
        "compatibility",
        "unsupported_title unsupported_description unverifiable_title check_failed_description",
      ),
      "about.*",
      "sidebar.miniflux_settings",
      "feed_table.modal_edit_feed_miniflux_link",
      "discover.api_key_required",
      "choices.needs_key",
    ],
  },
  {
    locales: ["en-US"],
    words: ["website"],
    reason: "Miniflux's own site, not the page of a story",
    keys: ["login.miniflux_official_website"],
  },
  {
    locales: ["pt-BR"],
    words: ["entry"],
    reason: '"entrada" is signing in, or a model\'s input tokens',
    keys: [
      ...keys(
        "login",
        "deep_link_confirm_description deep_link_insecure_description deep_link_refused_title",
      ),
      ...keys("article_intelligence", "model_limits_input model_limits_tokens price_paid"),
    ],
  },
  {
    locales: ["pt-BR"],
    words: ["entry", "shortcut"],
    reason: '"Shortcut Input" is the name of the variable in Apple\'s editor',
    keys: ["article_intelligence.guide_step_dictionary"],
  },
]

const matchesKey = (pattern, key) =>
  pattern.endsWith("*") ? key.startsWith(pattern.slice(0, -1)) : key === pattern

const allowed = (locale, key, word) =>
  EXCEPTIONS.some(
    (exception) =>
      exception.locales.includes(locale) &&
      exception.words.includes(word) &&
      exception.keys.some((pattern) => matchesKey(pattern, key)),
  )

const offences = (locale) => {
  const found = []
  for (const [key, value] of Object.entries(flatten(readLocale(locale)))) {
    const prose = value.replaceAll(/%\{[^}]+\}/g, "")
    for (const [word, pattern] of Object.entries(FORBIDDEN[locale])) {
      if (pattern.test(prose)) {
        found.push({ key, word, value })
      }
    }
  }
  return found
}

for (const locale of Object.keys(FORBIDDEN)) {
  test(`${locale}: every text uses the word list`, () => {
    const offenders = offences(locale)
      .filter(({ key, word }) => !allowed(locale, key, word))
      .map(({ key, word, value }) => `${key} [${word}] ${JSON.stringify(value)}`)
    assert.deepEqual(offenders, [], `${locale}:\n${offenders.join("\n")}`)
  })
}

test("every exception is still needed", () => {
  const found = Object.keys(FORBIDDEN).flatMap((locale) =>
    offences(locale).map((offence) => ({ ...offence, locale })),
  )
  for (const { words, keys: patterns, locales, reason } of EXCEPTIONS) {
    assert.ok(reason, "an exception needs its reason")
    for (const pattern of patterns) {
      assert.ok(
        found.some(
          ({ locale, key, word }) =>
            locales.includes(locale) && words.includes(word) && matchesKey(pattern, key),
        ),
        `${pattern} no longer needs ${words.join(", ")}`,
      )
    }
  }
})

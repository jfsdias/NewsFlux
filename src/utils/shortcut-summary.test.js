/* eslint-disable import/extensions -- Native ESM tests import these utilities directly. */

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  BASELINE_SUMMARY_LANGUAGES,
  buildSummaryProfile,
  serverSummaryLanguage,
  SUMMARY_LANGUAGE_OPTIONS,
  SUMMARY_LANGUAGES,
} from "./article-intelligence-profile.js"
import {
  bindShortcutResult,
  buildCallbackUrls,
  buildShortcutPayload,
  buildShortcutPrompt,
  buildShortcutUrl,
  capArticleText,
  createNonce,
  isAppleMobile,
  isNonce,
  MAX_ARTICLE_CHARS,
  MAX_RESULT_CHARS,
  parseShortcutResult,
  PENDING_TTL_MS,
  readShortcutCallback,
  sanitizePending,
  sanitizeShortcutName,
  shortcutLanguageInstruction,
  stripShortcutCallback,
} from "./shortcut-summary.js"

const NONCE = "0123456789abcdef0123456789abcdef"
const OTHER = "fedcba9876543210fedcba9876543210"
const NOW = 1_800_000_000_000
const pending = { nonce: NONCE, entryId: 501, createdAt: NOW - 1000, returnPath: "/entry/501" }

// --- language option mapping ---------------------------------------------------------------

test("every Settings language reaches the server as a value its contract accepts", () => {
  const modern = ["pt-BR", "original", "en", "es"]
  for (const language of SUMMARY_LANGUAGE_OPTIONS) {
    assert.ok(SUMMARY_LANGUAGES.includes(serverSummaryLanguage(language, modern)), language)
    // With no catalog (or an older server's) only the baseline is assumed.
    assert.ok(BASELINE_SUMMARY_LANGUAGES.includes(serverSummaryLanguage(language)), language)
  }
  assert.equal(serverSummaryLanguage("pt-BR"), "pt-BR")
  assert.equal(serverSummaryLanguage("original"), "original")
  // A server that does not list en/es is asked for the article's own language, never a silent pt-BR.
  assert.equal(serverSummaryLanguage("en"), "original")
  assert.equal(serverSummaryLanguage("es"), "original")
  assert.equal(serverSummaryLanguage("en", modern), "en")
  assert.equal(serverSummaryLanguage("es", modern), "es")
  assert.equal(serverSummaryLanguage("klingon", modern), "pt-BR")
  assert.equal(buildSummaryProfile({ aiSummaryLanguage: "en" }).language, "original")
  assert.equal(buildSummaryProfile({ aiSummaryLanguage: "pt-BR" }).language, "pt-BR")
  const catalog = { summaryLanguages: modern }
  assert.equal(buildSummaryProfile({ aiSummaryLanguage: "en" }, catalog).language, "en")
  assert.equal(buildSummaryProfile({ aiSummaryLanguage: "es" }, catalog).language, "es")
  assert.equal(buildSummaryProfile({ aiSummaryLanguage: "original" }, catalog).language, "original")
  assert.equal(buildSummaryProfile({ aiSummaryLanguage: "pt-BR" }, catalog).language, "pt-BR")
})

test("the Shortcut prompt names the chosen language", () => {
  assert.match(shortcutLanguageInstruction("en"), /in English\./u)
  assert.match(shortcutLanguageInstruction("es"), /in Spanish\./u)
  assert.match(shortcutLanguageInstruction("pt-BR"), /Brazilian Portuguese/u)
  assert.match(shortcutLanguageInstruction("original"), /same language as the article/u)
  assert.match(shortcutLanguageInstruction("nope"), /Brazilian Portuguese/u)
  for (const language of SUMMARY_LANGUAGE_OPTIONS) {
    const prompt = buildShortcutPrompt({ title: "T", text: "Body", language, length: "brief" })
    assert.ok(prompt.includes(shortcutLanguageInstruction(language)), language)
  }
})

// --- prompt and payload --------------------------------------------------------------------

test("the prompt carries the title and the article text, capped at a word boundary", () => {
  const prompt = buildShortcutPrompt({
    title: "A  title\nwith a break",
    text: "First paragraph.\n\n\n\nSecond\u0000 paragraph.",
    language: "en",
    length: "standard",
  })
  assert.match(prompt, /Title: A title with a break\n/u)
  assert.match(prompt, /Article:\nFirst paragraph\.\n\nSecond paragraph\.$/u)
  assert.doesNotMatch(prompt, /shortened/u)

  const long = "word ".repeat(3000)
  const capped = capArticleText(long)
  assert.equal(capped.truncated, true)
  assert.ok(capped.text.length <= MAX_ARTICLE_CHARS)
  assert.match(capped.text, /word$/u)
  assert.match(buildShortcutPrompt({ title: "", text: long, language: "en" }), /shortened to fit/u)
})

test("a short article asks for less: one or two sentences and only the points it supports", () => {
  const prompt = buildShortcutPrompt({
    title: "",
    text: "Two lines.",
    language: "en",
    length: "detailed",
  })
  assert.match(
    prompt,
    /If the article is short, write less: one or two sentences and only the points it supports\./u,
  )
})

test("the payload is JSON with version, nonce and prompt only", () => {
  const payload = JSON.parse(buildShortcutPayload({ nonce: NONCE, prompt: "P" }))
  assert.deepEqual(payload, { v: 1, nonce: NONCE, prompt: "P" })
})

test("nonces are 128 random bits in hex", () => {
  const nonce = createNonce()
  assert.ok(isNonce(nonce))
  assert.notEqual(createNonce(), nonce)
  assert.equal(isNonce("0123"), false)
  assert.equal(isNonce(NONCE.toUpperCase()), false)
})

test("the Shortcut name is trimmed, kept short and free of control characters", () => {
  assert.equal(sanitizeShortcutName("  My Summary \n"), "My Summary")
  assert.equal(sanitizeShortcutName(""), "NewsFlux Summary")
  assert.equal(sanitizeShortcutName("x".repeat(65)), "NewsFlux Summary")
  assert.equal(sanitizeShortcutName(42, "Kept"), "Kept")
})

// --- URLs ----------------------------------------------------------------------------------

test("run-shortcut URL: name and text percent-encoded, no callback in an installed app", () => {
  const url = buildShortcutUrl({ name: "NewsFlux Summary", payload: '{"a":"b c&d"}' })
  assert.equal(
    url,
    "shortcuts://run-shortcut?name=NewsFlux%20Summary&input=text&text=%7B%22a%22%3A%22b%20c%26d%22%7D",
  )
  const parsed = new URL(url)
  assert.equal(parsed.searchParams.get("text"), '{"a":"b c&d"}')
  assert.equal(parsed.searchParams.get("x-success"), null)
})

test("x-callback URL: success, cancel and error come back to this app's origin, in the fragment", () => {
  const callbacks = buildCallbackUrls("https://reader.example", "/")
  assert.deepEqual(callbacks, {
    success: "https://reader.example/#nf-shortcut=success",
    cancel: "https://reader.example/#nf-shortcut=cancel",
    error: "https://reader.example/#nf-shortcut=error",
  })
  assert.equal(
    buildCallbackUrls("https://r.example", "/app").success,
    "https://r.example/app/#nf-shortcut=success",
  )
  const url = buildShortcutUrl({ name: "S", payload: "p", callbacks })
  assert.match(url, /^shortcuts:\/\/x-callback-url\/run-shortcut\?/u)
  const parsed = new URL(url)
  assert.equal(parsed.searchParams.get("x-success"), callbacks.success)
  assert.equal(parsed.searchParams.get("x-cancel"), callbacks.cancel)
  assert.equal(parsed.searchParams.get("x-error"), callbacks.error)
})

test("a callback is read from the fragment or the query, and anything else is not a callback", () => {
  const result = encodeURIComponent(`NFS1 ${NONCE}\nHello`)
  assert.deepEqual(readShortcutCallback({ hash: `#nf-shortcut=success?result=${result}` }), {
    kind: "success",
    result: `NFS1 ${NONCE}\nHello`,
    errorMessage: null,
  })
  assert.deepEqual(
    readShortcutCallback({ search: `?result=${result}`, hash: "#nf-shortcut=success" }),
    { kind: "success", result: `NFS1 ${NONCE}\nHello`, errorMessage: null },
  )
  assert.equal(
    readShortcutCallback({ hash: "#nf-shortcut=error&errorMessage=Not%20found" }).errorMessage,
    "Not found",
  )
  assert.equal(readShortcutCallback({ search: `?result=${result}`, hash: "" }), null)
  assert.equal(readShortcutCallback({ hash: "#nf-shortcut=other" }), null)
  assert.equal(readShortcutCallback({ hash: "#top" }), null)
})

test("stripping a callback keeps the path and unrelated query, drops the result", () => {
  assert.equal(
    stripShortcutCallback({ pathname: "/", search: "?result=secret&x=1&errorMessage=e" }),
    "/?x=1",
  )
  assert.equal(stripShortcutCallback({ pathname: "/app/", search: "" }), "/app/")
})

// --- result parsing and binding --------------------------------------------------------------

test("a result needs the NFS1 header with a nonce, and is cleaned and capped", () => {
  assert.deepEqual(parseShortcutResult(`NFS1 ${NONCE}\r\nLine one.\r\n- point`), {
    nonce: NONCE,
    summary: "Line one.\n- point",
    truncated: false,
  })
  assert.equal(parseShortcutResult(`  NFS1 ${NONCE.toUpperCase()}\nX`).nonce, NONCE)
  assert.equal(parseShortcutResult("Just a summary"), null)
  assert.equal(parseShortcutResult(`NFS1 ${NONCE}\n   `), null)
  assert.equal(parseShortcutResult(`NFS1 1234\nText`), null)
  assert.equal(parseShortcutResult(null), null)
  const html = parseShortcutResult(`NFS1 ${NONCE}\n<img src=x onerror=alert(1)>‮evil`)
  // Kept as text (React renders it as text), bidi overrides removed.
  assert.equal(html.summary, "<img src=x onerror=alert(1)> evil")
  const long = parseShortcutResult(`NFS1 ${NONCE}\n${"a".repeat(MAX_RESULT_CHARS + 50)}`)
  assert.equal(long.truncated, true)
  assert.equal(long.summary.length, MAX_RESULT_CHARS + 1)
})

test("a result binds only to the pending request's article, nonce and time window", () => {
  const raw = `NFS1 ${NONCE}\nSummary text`
  assert.deepEqual(bindShortcutResult({ raw, pending, entryId: 501, now: NOW }), {
    ok: true,
    entryId: 501,
    summary: "Summary text",
    truncated: false,
  })
  // A callback (no article on screen yet) follows the pending request's own article.
  assert.equal(bindShortcutResult({ raw, pending, now: NOW }).entryId, 501)
  assert.deepEqual(bindShortcutResult({ raw, pending, entryId: 502, now: NOW }), {
    ok: false,
    reason: "mismatch",
  })
  assert.deepEqual(
    bindShortcutResult({ raw: `NFS1 ${OTHER}\nForged`, pending, entryId: 501, now: NOW }),
    { ok: false, reason: "mismatch" },
  )
  assert.deepEqual(bindShortcutResult({ raw, pending: null, entryId: 501, now: NOW }), {
    ok: false,
    reason: "no_request",
  })
  assert.deepEqual(
    bindShortcutResult({ raw, pending, entryId: 501, now: pending.createdAt + PENDING_TTL_MS + 1 }),
    { ok: false, reason: "expired" },
  )
  assert.deepEqual(bindShortcutResult({ raw: "no header", pending, entryId: 501, now: NOW }), {
    ok: false,
    reason: "format",
  })
})

test("stored pending requests are validated before use", () => {
  assert.deepEqual(sanitizePending(pending), pending)
  assert.equal(sanitizePending({ ...pending, nonce: "x" }), null)
  assert.equal(sanitizePending({ ...pending, entryId: -1 }), null)
  assert.equal(sanitizePending("nope"), null)
})

// --- platform ------------------------------------------------------------------------------

test("iPhone and iPad (including iPadOS's desktop user agent) are Apple mobile; a Mac is not", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15"
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15"
  assert.equal(isAppleMobile({ userAgent: iphone, platform: "iPhone", maxTouchPoints: 5 }), true)
  assert.equal(isAppleMobile({ userAgent: mac, platform: "MacIntel", maxTouchPoints: 5 }), true)
  assert.equal(isAppleMobile({ userAgent: mac, platform: "MacIntel", maxTouchPoints: 0 }), false)
  assert.equal(
    isAppleMobile({
      userAgent: "Mozilla/5.0 (Linux; Android 15)",
      platform: "Linux",
      maxTouchPoints: 5,
    }),
    false,
  )
  assert.equal(isAppleMobile(), false)
})

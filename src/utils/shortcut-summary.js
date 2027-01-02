// Summaries made on the reader's own iPhone or iPad through an iOS Shortcut ("Use Model").
//
// A web app cannot call Shortcuts directly. NewsFlux opens
//   shortcuts://run-shortcut?name=<name>&input=text&text=<payload>
// where <payload> is a small JSON object { v, nonce, prompt } built here: the prompt (the
// instructions, the chosen language and the article text, capped) and a one-time nonce.
// The Shortcut sends the prompt to "Use Model", then copies `NFS1 <nonce>` + a newline + the
// model's reply to the clipboard (and outputs it). The reader comes back to NewsFlux and pastes
// it; in a Safari tab (not the installed app) NewsFlux also asks Shortcuts to come back by
// itself through x-callback-url. Either way the text must carry the nonce of the request still
// pending for that article, or it is ignored.
//
// Everything in this file is pure (no DOM, no storage) so it can be unit tested.

export const SUMMARY_ENGINE_SERVER = "server"
export const SUMMARY_ENGINE_SHORTCUT = "shortcut"
// The phone app only: the system's own model writes the summary (docs/native-bridge.md).
export const SUMMARY_ENGINE_DEVICE = "device"
export const SUMMARY_ENGINES = [
  SUMMARY_ENGINE_SERVER,
  SUMMARY_ENGINE_SHORTCUT,
  SUMMARY_ENGINE_DEVICE,
]

export const DEFAULT_SHORTCUT_NAME = "NewsFlux Summary"
const MAX_SHORTCUT_NAME_LENGTH = 64
// The on-device model reads 4096 tokens per session, input and output together. About 6000
// characters of article leaves room for the instructions and the reply.
export const MAX_ARTICLE_CHARS = 6000
// The reply is untrusted text: anything longer is cut.
export const MAX_RESULT_CHARS = 4000
// A request older than this is no longer accepted.
export const PENDING_TTL_MS = 15 * 60 * 1000
const CALLBACK_MARKER = "nf-shortcut"

const NONCE_PATTERN = /^[0-9a-f]{32}$/u
// Control, zero-width and bidi-override characters: never part of a name or a summary.
const CONTROL_CHARACTERS =
  // eslint-disable-next-line no-control-regex -- matching them is the point
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/gu

export const sanitizeShortcutName = (value, fallback = DEFAULT_SHORTCUT_NAME) => {
  if (typeof value !== "string") {
    return fallback
  }
  const name = value.replaceAll(CONTROL_CHARACTERS, "").trim()
  return name.length > 0 && name.length <= MAX_SHORTCUT_NAME_LENGTH ? name : fallback
}

// 128 random bits as 32 lowercase hex characters.
export const createNonce = (cryptoObject = globalThis.crypto) => {
  const bytes = new Uint8Array(16)
  cryptoObject.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export const isNonce = (value) => typeof value === "string" && NONCE_PATTERN.test(value)

// --- Platform -----------------------------------------------------------------------------

// iPhone, iPod or iPad (iPadOS reports a Mac user agent, but a Mac has no touch points).
export const isAppleMobile = ({ userAgent = "", platform = "", maxTouchPoints = 0 } = {}) =>
  /\b(iPhone|iPad|iPod)\b/u.test(userAgent) ||
  ((platform === "MacIntel" || /\bMacintosh\b/u.test(userAgent)) && maxTouchPoints > 1)

// Where Apple's Shortcuts app exists: the devices above and the Mac.
export const isAppleDevice = (info = {}) =>
  isAppleMobile(info) || /\bMacintosh\b/u.test(info.userAgent ?? "")

// --- Prompt ------------------------------------------------------------------------------------

const LANGUAGE_INSTRUCTIONS = {
  original: "Write the summary in the same language as the article.",
  "pt-BR": "Write the summary in Brazilian Portuguese.",
  en: "Write the summary in English.",
  es: "Write the summary in Spanish.",
}

const LENGTH_INSTRUCTIONS = {
  brief: "Keep it to at most three sentences.",
  standard:
    'Write one short paragraph, then up to five key points, one per line, each starting with "- ".',
  detailed:
    'Write two short paragraphs, then up to six key points, one per line, each starting with "- ".',
}

export const shortcutLanguageInstruction = (language) =>
  LANGUAGE_INSTRUCTIONS[language] ?? LANGUAGE_INSTRUCTIONS["pt-BR"]

const collapse = (text) =>
  String(text ?? "")
    .replaceAll(CONTROL_CHARACTERS, " ")
    .replaceAll(/[ \t\f\v\u00A0]+/gu, " ")
    .replaceAll(/ *\n */gu, "\n")
    .replaceAll(/\n{3,}/gu, "\n\n")
    .trim()

// Cuts at a word boundary near the limit.
export const capArticleText = (text, max = MAX_ARTICLE_CHARS) => {
  const clean = collapse(text)
  if (clean.length <= max) {
    return { text: clean, truncated: false }
  }
  const cut = clean.slice(0, max)
  const lastSpace = cut.search(/\s\S*$/u)
  return { text: (lastSpace > max * 0.8 ? cut.slice(0, lastSpace) : cut).trim(), truncated: true }
}

export const buildShortcutPrompt = ({ title, text, language, length }) => {
  const article = capArticleText(text)
  const lines = [
    "Summarize the news article below for a reader.",
    LENGTH_INSTRUCTIONS[length] ?? LENGTH_INSTRUCTIONS.standard,
    "If the article is short, write less: one or two sentences and only the points it supports.",
    shortcutLanguageInstruction(language),
    "Use only what the article says. Do not add facts, opinions or links. Reply with plain text only.",
  ]
  if (article.truncated) {
    lines.push("The article was shortened to fit; summarize the part given.")
  }
  const cleanTitle = collapse(title).replaceAll("\n", " ")
  return `${lines.join(" ")}\n\n${cleanTitle ? `Title: ${cleanTitle}\n\n` : ""}Article:\n${article.text}`
}

export const buildShortcutPayload = ({ nonce, prompt }) => JSON.stringify({ v: 1, nonce, prompt })

// --- URLs ------------------------------------------------------------------------------------

// `callbacks` ({ success, cancel, error }) only when the page can be reopened by a URL (a Safari
// tab): an installed web app is never reopened by one, iOS opens Safari instead.
/**
 * @param {{ name: string, payload: string, callbacks?: { success: string, cancel: string, error: string } | null }} options
 */
export const buildShortcutUrl = ({ name, payload, callbacks = null }) => {
  const params = new URLSearchParams()
  params.set("name", name)
  params.set("input", "text")
  params.set("text", payload)
  if (callbacks) {
    params.set("x-success", callbacks.success)
    params.set("x-cancel", callbacks.cancel)
    params.set("x-error", callbacks.error)
  }
  // URLSearchParams encodes spaces as "+"; Shortcuts expects percent-encoding.
  const query = params.toString().replaceAll("+", "%20")
  return callbacks
    ? `shortcuts://x-callback-url/run-shortcut?${query}`
    : `shortcuts://run-shortcut?${query}`
}

// Shortcuts appends `result` (or `errorMessage`) to these. The marker sits in the fragment, so a
// result Shortcuts appends after it stays in the fragment and never reaches a server log.
export const buildCallbackUrls = (origin, basePath = "/") => {
  const base = `${origin}${basePath.endsWith("/") ? basePath : `${basePath}/`}`
  return {
    success: `${base}#${CALLBACK_MARKER}=success`,
    cancel: `${base}#${CALLBACK_MARKER}=cancel`,
    error: `${base}#${CALLBACK_MARKER}=error`,
  }
}

// Reads a callback from a location ({ search, hash }). Shortcuts may append its parameter to the
// fragment (after the marker) or to the query; both are read. Returns null when the location is
// not a NewsFlux Shortcut callback.
export const readShortcutCallback = ({ search = "", hash = "" } = {}) => {
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash
  if (!fragment.startsWith(`${CALLBACK_MARKER}=`)) {
    return null
  }
  const fragmentParams = new URLSearchParams(fragment.replace(/[?]/u, "&"))
  const queryParams = new URLSearchParams(search)
  const kind = fragmentParams.get(CALLBACK_MARKER)
  // kind may be null (no marker); null simply matches none of the known kinds.
  if (
    !(/** @type {readonly (string | null)[]} */ (["success", "cancel", "error"]).includes(kind))
  ) {
    return null
  }
  const pick = (name) => fragmentParams.get(name) ?? queryParams.get(name)
  return { kind, result: pick("result"), errorMessage: pick("errorMessage") }
}

// The same location without the callback: the marker, `result` and `errorMessage` go, anything
// else stays.
export const stripShortcutCallback = ({ pathname = "/", search = "" }) => {
  const params = new URLSearchParams(search)
  params.delete("result")
  params.delete("errorMessage")
  const query = params.toString()
  return `${pathname}${query ? `?${query}` : ""}`
}

// --- Result ----------------------------------------------------------------------------------

// `NFS1 <nonce>` on the first line, the summary after it. Returns null for anything else.
export const parseShortcutResult = (raw) => {
  if (typeof raw !== "string") {
    return null
  }
  const text = raw.replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim()
  const match = /^NFS1[ \t]+([0-9a-fA-F]{32})[ \t]*\n([\s\S]*)$/u.exec(text)
  if (!match) {
    return null
  }
  const summary = collapse(match[2])
  if (!summary) {
    return null
  }
  const truncated = summary.length > MAX_RESULT_CHARS
  return {
    nonce: match[1].toLowerCase(),
    summary: truncated ? `${summary.slice(0, MAX_RESULT_CHARS).trimEnd()}…` : summary,
    truncated,
  }
}

const isPending = (pending) =>
  pending !== null &&
  typeof pending === "object" &&
  isNonce(pending.nonce) &&
  Number.isSafeInteger(pending.entryId) &&
  pending.entryId > 0 &&
  Number.isFinite(pending.createdAt)

// Binds a returned text to the request it answers. `entryId` is the article the text is being
// attached to (null for a callback, which follows the pending request's own article).
// Returns { ok: true, entryId, summary, truncated } or { ok: false, reason }.
/**
 * @param {{ raw: string, pending: Object | null, entryId?: string | number | null, now?: number }} options
 * @returns {{ ok: true, entryId: number, summary: string, truncated: boolean } | { ok: false, reason: string }}
 */
export const bindShortcutResult = ({ raw, pending, entryId = null, now = Date.now() }) => {
  const parsed = parseShortcutResult(raw)
  if (!parsed) {
    return { ok: false, reason: "format" }
  }
  if (!isPending(pending)) {
    return { ok: false, reason: "no_request" }
  }
  if (now - pending.createdAt > PENDING_TTL_MS || now < pending.createdAt) {
    return { ok: false, reason: "expired" }
  }
  if (parsed.nonce !== pending.nonce) {
    return { ok: false, reason: "mismatch" }
  }
  if (entryId !== null && Number(entryId) !== pending.entryId) {
    return { ok: false, reason: "mismatch" }
  }
  return {
    ok: true,
    entryId: pending.entryId,
    summary: parsed.summary,
    truncated: parsed.truncated,
  }
}

export const sanitizePending = (value) => (isPending(value) ? value : null)

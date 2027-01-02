/** Summaries and translation made by the phone itself: the text never leaves it. */
import { callNative, nativeBridge, onNative } from "./bridge"

import { deviceIntelligenceState } from "@/store/nativeAppState"
import { parseFeedHtml, readableBlocks } from "@/utils/speech-items"

const BLOCKS = "p, h1, h2, h3, h4, h5, h6, li, pre, blockquote, figcaption"
const MAX_TEXT = 24_000

export const applyDeviceIntelligence = (result) => {
  if (result) {
    deviceIntelligenceState.set({
      summarize: Boolean(result.summarize),
      translate: Boolean(result.translate),
      name: result.name ?? "",
      reason: result.reason ?? "",
      progress: Number.isFinite(result.progress) ? result.progress : null,
    })
  }
}

export const refreshDeviceIntelligence = async () =>
  applyDeviceIntelligence(await callNative("intelligence"))

/** Android downloads its model only when asked. */
export const prepareDeviceIntelligence = async () =>
  applyDeviceIntelligence(await callNative("prepareIntelligence"))

/** The story in plain text, one block per line. */
export const plainStoryText = (entry) =>
  readableBlocks(parseFeedHtml(entry.content ?? ""))
    .map((block) => block.trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_TEXT)

// The settings say "original" for the language of the article; the phone detects it.
export const deviceLanguage = (language) => (language === "original" ? "" : language)

/** `onText` hears what is written so far; aborting `signal` stops the phone too. */
export const summarizeOnDevice = async (
  entry,
  { focus, language, length, onText, requestId, signal },
) => {
  const stopListening = onNative("summaryProgress", (progress) => {
    if (progress.requestId === requestId && !signal.aborted) {
      onText(progress.text)
    }
  })
  const cancel = () => void callNative("cancelSummary", { requestId })
  signal.addEventListener("abort", cancel, { once: true })
  const title = entry.title ?? ""
  try {
    // Only the phone reaches these calls: both callers gate on deviceIntelligenceState, which no
    // web session ever sets (applyDeviceIntelligence only runs on a native answer), so the bridge
    // is connected here. The optional chain satisfies strictNullChecks and keeps the call in the
    // shape native-contract.test.js scans for.
    const result = await nativeBridge()?.summarize({
      requestId,
      title,
      text: plainStoryText(entry) || title,
      language: deviceLanguage(language),
      length,
      focus,
    })
    return String(result?.text ?? "").trim()
  } finally {
    signal.removeEventListener("abort", cancel)
    stopListening()
  }
}

const kindOf = (element) => {
  const tag = element.tagName.toLowerCase()
  if (/^h[1-6]$/u.test(tag)) {
    return { kind: "heading", level: Number(tag[1]) }
  }
  if (tag === "li") {
    return {
      kind: "list_item",
      list: element.closest("ol, ul")?.tagName === "OL" ? "ordered" : "unordered",
    }
  }
  return { kind: tag === "pre" ? "code" : tag === "blockquote" ? "quote" : "paragraph" }
}

/**
 * The article translated by the phone, in the shape the reader already shows for the server's
 * translation: one chunk with every block (see utils/article-translation.js).
 */
export const translateOnDevice = async (entry, target) => {
  const body = parseFeedHtml(entry.content)
  const blocks = [...body.querySelectorAll(BLOCKS)]
    .filter((element) => !element.querySelector(BLOCKS) && element.textContent.trim() !== "")
    .map((element, index) => ({
      id: `d${index}`,
      ...kindOf(element),
      continues: false,
      text: element.textContent.replaceAll(/\s+/gu, " ").trim(),
    }))
  const translatable = blocks.filter((block) => block.kind !== "code")
  if (translatable.length === 0) {
    return null
  }
  const { texts } =
    (await nativeBridge()?.translate({
      texts: translatable.map((block) => block.text),
      source: "",
      target,
    })) ?? {}
  if (!Array.isArray(texts) || texts.length !== translatable.length) {
    throw new Error("Incomplete translation")
  }
  const translated = new Map(translatable.map((block, index) => [block.id, texts[index]]))
  return {
    chunkCount: 1,
    fingerprint: "device",
    chunks: [blocks.map((block) => ({ ...block, text: translated.get(block.id) ?? block.text }))],
  }
}

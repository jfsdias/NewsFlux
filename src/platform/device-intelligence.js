/** Summaries and translation made by the phone itself: the text never leaves it. */
import { callNative, nativeBridge } from "./bridge"

import { deviceIntelligenceState } from "@/store/nativeAppState"
import { parseFeedHtml, readableBlocks } from "@/utils/speech-items"

const BLOCKS = "p, h1, h2, h3, h4, h5, h6, li, pre, blockquote, figcaption"
const MAX_SUMMARY_TEXT = 24_000

export const refreshDeviceIntelligence = async () => {
  const result = await callNative("intelligence")
  if (result) {
    deviceIntelligenceState.set({
      summarize: Boolean(result.summarize),
      translate: Boolean(result.translate),
      reason: result.reason ?? "",
    })
  }
}

export const summarizeOnDevice = async (entry, language) => {
  const text = readableBlocks(parseFeedHtml(entry.content))
    .map((block) => block.trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_SUMMARY_TEXT)
  const result = await nativeBridge().summarize({
    title: entry.title ?? "",
    text: text || (entry.title ?? ""),
    language,
  })
  return String(result?.text ?? "").trim()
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
  const { texts } = await nativeBridge().translate({
    texts: translatable.map((block) => block.text),
    source: "",
    target,
  })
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

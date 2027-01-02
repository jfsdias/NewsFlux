/**
 * Pure helpers for reading an article aloud with the Web Speech API: feature detection, language
 * and voice choice, and splitting text into utterance-sized chunks (iOS Safari cuts or stalls on
 * long utterances).
 */

// Short enough for iOS Safari, long enough to keep prosody across a sentence or two.
export const MAX_CHUNK_LENGTH = 200

/**
 * @param {{ speechSynthesis?: unknown, SpeechSynthesisUtterance?: unknown }} [scope]
 * @returns {boolean}
 */
export const isSpeechSupported = (scope = globalThis) =>
  Boolean(scope?.speechSynthesis) && typeof scope?.SpeechSynthesisUtterance === "function"

/**
 * Canonical BCP 47 spelling ("pt_br" -> "pt-BR"), or "" when the value is not a language tag.
 *
 * @param {unknown} value
 * @returns {string}
 */
export const normalizeSpeechLang = (value) => {
  if (typeof value !== "string") {
    return ""
  }
  const [primary, ...rest] = value.trim().replaceAll("_", "-").split("-", 8)
  if (!/^[A-Za-z]{2,3}$/u.test(primary ?? "")) {
    return ""
  }
  const subtags = rest.filter((part) => /^[A-Za-z0-9]{2,8}$/u.test(part))
  return [
    primary.toLowerCase(),
    ...subtags.map((part) => (part.length === 2 ? part.toUpperCase() : part)),
  ].join("-")
}

const sameLang = (left, right) => left.toLowerCase() === right.toLowerCase()
const primaryOf = (lang) => lang.split("-", 1)[0].toLowerCase()
const rank = (voice) => (voice.default ? 2 : 0) + (voice.localService ? 1 : 0)

const bestVoice = (candidates) => {
  let top = null
  for (const voice of candidates) {
    if (top === null || rank(voice) > rank(top)) {
      top = voice
    }
  }
  return top
}

/**
 * Picks the voice for an article language: exact tag, then same primary language; among equals a
 * default voice, then a local (offline) one. Returns null for no language or no match so the
 * browser keeps its own default voice.
 *
 * @param {Array<{ lang: string, default?: boolean, localService?: boolean }>} voices
 * @param {unknown} lang
 * @returns {SpeechSynthesisVoice | null}
 */
export const selectSpeechVoice = (voices, lang) => {
  const wanted = normalizeSpeechLang(lang)
  if (!wanted || !Array.isArray(voices)) {
    return null
  }
  const tagged = voices.filter((voice) => normalizeSpeechLang(voice?.lang))
  return (
    bestVoice(tagged.filter((voice) => sameLang(normalizeSpeechLang(voice.lang), wanted))) ??
    bestVoice(
      tagged.filter((voice) => primaryOf(normalizeSpeechLang(voice.lang)) === primaryOf(wanted)),
    )
  )
}

const cleanText = (text) => (typeof text === "string" ? text.replaceAll(/\s+/gu, " ").trim() : "")

/**
 * Splits text after sentence-ending punctuation (Latin and CJK).
 *
 * @param {string} text
 * @returns {string[]}
 */
export const splitSentences = (text) =>
  cleanText(text)
    .split(/(?<=[.!?…。！？]["')\]”’]*)\s+|(?<=[。！？])/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean)

const splitLongSentence = (sentence, maxLength) => {
  const pieces = []
  let current = ""
  for (const word of sentence.split(" ")) {
    if (word.length > maxLength) {
      if (current) {
        pieces.push(current)
        current = ""
      }
      for (let offset = 0; offset < word.length; offset += maxLength) {
        pieces.push(word.slice(offset, offset + maxLength))
      }
    } else if (current && current.length + 1 + word.length > maxLength) {
      pieces.push(current)
      current = word
    } else {
      current = current ? `${current} ${word}` : word
    }
  }
  if (current) {
    pieces.push(current)
  }
  return pieces
}

/**
 * Splits one paragraph into chunks of at most `maxLength` characters, breaking at sentence ends
 * and only inside a sentence (at word boundaries) when a single sentence is too long.
 *
 * @param {string} text
 * @param {number} [maxLength]
 * @returns {string[]}
 */
export const chunkText = (text, maxLength = MAX_CHUNK_LENGTH) => {
  const chunks = []
  let current = ""
  for (const sentence of splitSentences(text)) {
    const parts = sentence.length > maxLength ? splitLongSentence(sentence, maxLength) : [sentence]
    for (const part of parts) {
      if (current && current.length + 1 + part.length > maxLength) {
        chunks.push(current)
        current = part
      } else {
        current = current ? `${current} ${part}` : part
      }
    }
  }
  if (current) {
    chunks.push(current)
  }
  return chunks
}

/**
 * Flattens paragraphs into the utterance queue. Each item remembers its paragraph so the player
 * can skip by paragraph.
 *
 * @param {string[]} blocks
 * @param {number} [maxLength]
 * @returns {{ queue: Array<{ text: string, block: number }>, blockCount: number }}
 */
export const buildSpeechQueue = (blocks, maxLength = MAX_CHUNK_LENGTH) => {
  const queue = []
  let blockCount = 0
  for (const block of blocks) {
    const chunks = chunkText(block, maxLength)
    if (chunks.length === 0) {
      continue
    }
    for (const text of chunks) {
      queue.push({ block: blockCount, text })
    }
    blockCount += 1
  }
  return { blockCount, queue }
}

/**
 * Queue position where a paragraph starts, clamped to the queue; -1 for an empty queue.
 *
 * @param {Array<{ block: number }>} queue
 * @param {number} block
 * @returns {number}
 */
export const findQueueIndexForBlock = (queue, block) => {
  if (queue.length === 0) {
    return -1
  }
  const last = queue.at(-1)?.block ?? 0
  const target = Math.min(Math.max(block, 0), last)
  return queue.findIndex((item) => item.block === target)
}

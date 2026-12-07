import assert from "node:assert/strict"
import test from "node:test"

const {
  buildSpeechQueue,
  chunkText,
  findQueueIndexForBlock,
  isSpeechSupported,
  normalizeSpeechLang,
  selectSpeechVoice,
  splitSentences,
} = await import(new URL("article-speech.js", import.meta.url))

test("support needs both speechSynthesis and the utterance constructor", () => {
  assert.equal(isSpeechSupported({}), false)
  assert.equal(isSpeechSupported({ speechSynthesis: {} }), false)
  assert.equal(isSpeechSupported({ speechSynthesis: {}, SpeechSynthesisUtterance: class {} }), true)
  assert.equal(isSpeechSupported(null), false)
})

test("language tags are normalised and junk is rejected", () => {
  assert.equal(normalizeSpeechLang("pt_br"), "pt-BR")
  assert.equal(normalizeSpeechLang(" EN-us "), "en-US")
  assert.equal(normalizeSpeechLang("zh-Hant-TW"), "zh-Hant-TW")
  assert.equal(normalizeSpeechLang("x"), "")
  assert.equal(normalizeSpeechLang("english"), "")
  assert.equal(normalizeSpeechLang(), "")
})

test("voice choice prefers the exact tag, then the language, then nothing", () => {
  const voices = [
    { lang: "en-US", name: "en-us" },
    { lang: "pt-PT", name: "pt-pt" },
    { lang: "pt_BR", name: "pt-br-remote" },
    { lang: "pt-BR", localService: true, name: "pt-br-local" },
  ]
  assert.equal(selectSpeechVoice(voices, "pt-br").name, "pt-br-local")
  assert.equal(selectSpeechVoice(voices, "pt-AO").name, "pt-br-local")
  assert.equal(selectSpeechVoice(voices, "en").name, "en-us")
  assert.equal(selectSpeechVoice(voices, "de-DE"), null)
  assert.equal(selectSpeechVoice(voices, ""), null)
  assert.equal(selectSpeechVoice([], "en"), null)
  assert.equal(selectSpeechVoice("none", "en"), null)
})

test("a default voice wins over a local one among equals", () => {
  const voices = [
    { lang: "fr-FR", localService: true, name: "local" },
    { default: true, lang: "fr-FR", name: "default" },
  ]
  assert.equal(selectSpeechVoice(voices, "fr-FR").name, "default")
})

test("sentences split after terminal punctuation, including quotes and CJK", () => {
  assert.deepEqual(splitSentences("One. Two!  Three? “Four.” Five"), [
    "One.",
    "Two!",
    "Three?",
    "“Four.”",
    "Five",
  ])
  assert.deepEqual(splitSentences("今日は晴れ。明日は雨。"), ["今日は晴れ。", "明日は雨。"])
  assert.deepEqual(splitSentences("  \n "), [])
})

test("chunks never exceed the limit and keep every word in order", () => {
  const text = Array.from(
    { length: 12 },
    (_, index) => `Sentence number ${index} has a few words in it.`,
  ).join(" ")
  const chunks = chunkText(text, 100)
  assert.ok(chunks.length > 1)
  assert.ok(chunks.every((chunk) => chunk.length <= 100))
  assert.equal(chunks.join(" "), text)
})

test("a single over-long sentence is split at word boundaries", () => {
  const text = Array.from({ length: 60 }, (_, index) => `word${index}`).join(" ")
  const chunks = chunkText(text, 80)
  assert.ok(chunks.every((chunk) => chunk.length <= 80))
  assert.equal(chunks.join(" "), text)
})

test("an unbroken run longer than the limit is cut so no utterance is oversized", () => {
  const chunks = chunkText("a".repeat(450), 200)
  assert.deepEqual(
    chunks.map((chunk) => chunk.length),
    [200, 200, 50],
  )
})

test("the queue skips empty paragraphs and numbers the rest", () => {
  const { blockCount, queue } = buildSpeechQueue(["Title", "", "  ", "Short one. Short two."], 12)
  assert.equal(blockCount, 2)
  assert.deepEqual(
    queue.map(({ block, text }) => [block, text]),
    [
      [0, "Title"],
      [1, "Short one."],
      [1, "Short two."],
    ],
  )
})

test("paragraph skip lands on the first chunk of a clamped paragraph", () => {
  const { queue } = buildSpeechQueue(["A.", "B. C.", "D."], 3)
  assert.equal(findQueueIndexForBlock(queue, 1), 1)
  assert.equal(findQueueIndexForBlock(queue, 2), 3)
  assert.equal(findQueueIndexForBlock(queue, 99), 3)
  assert.equal(findQueueIndexForBlock(queue, -4), 0)
  assert.equal(findQueueIndexForBlock([], 0), -1)
})

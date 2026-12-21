/* eslint-disable import/extensions -- node --test needs the explicit extension */
import assert from "node:assert/strict"
import test from "node:test"

import {
  CLICKBAIT_FEATURES,
  CLICKBAIT_MODEL,
  clickbaitFeatures,
  deriveFeedThreshold,
  scoreClickbait,
} from "./clickbait.js"

test("the versioned model JSON has the contract shape", () => {
  assert.equal(CLICKBAIT_MODEL.version, 1)
  assert.ok(Array.isArray(CLICKBAIT_MODEL.features) && CLICKBAIT_MODEL.features.length >= 10)
  assert.deepEqual([...CLICKBAIT_MODEL.features], [...CLICKBAIT_FEATURES])
  assert.equal(CLICKBAIT_MODEL.weights.length, CLICKBAIT_MODEL.features.length)
  assert.ok(CLICKBAIT_MODEL.weights.every((w) => Number.isFinite(w)))
  assert.ok(Number.isFinite(CLICKBAIT_MODEL.bias))
  assert.ok(CLICKBAIT_MODEL.threshold > 0 && CLICKBAIT_MODEL.threshold < 1)
})

test("features are explainable and bounded in [0, 1]", () => {
  const bait = clickbaitFeatures(
    "Você não vai acreditar no que este cachorro fez no casamento?",
    "Autoridades locais informaram que os detalhes completos serão divulgados em uma coletiva ainda nesta semana.",
  )
  for (const [name, value] of Object.entries(bait)) {
    assert.ok(CLICKBAIT_FEATURES.includes(name), name)
    assert.ok(value >= 0 && value <= 1, `${name}=${value}`)
  }
  assert.equal(bait.curiosity_lexicon, 1) // "voce nao vai acreditar"
  assert.equal(bait.question_in_title, 1)
  assert.equal(bait.deictic_no_referent, 1) // "este"
  assert.equal(bait.superlative_emotion, 0)

  const news = clickbaitFeatures(
    "Banco Central mantém taxa de juros em 10,5% ao ano",
    "O comitê de política monetária avaliou os indicadores de inflação e atividade econômica antes da decisão unânime desta quarta-feira.",
  )
  assert.equal(news.curiosity_lexicon, 0)
  assert.equal(news.question_in_title, 0)
  assert.equal(news.list_number_start, 0)
  assert.equal(news.deictic_no_referent, 0)
})

test("a list number at the start and a trailing colon are detected", () => {
  assert.equal(clickbaitFeatures("7 coisas que você nunca deve fazer").list_number_start, 1)
  assert.equal(clickbaitFeatures("7 coisas que você nunca deve fazer").question_in_title, 0)
  assert.equal(clickbaitFeatures("O que acontece a seguir:").ends_with_colon_or_ellipsis, 1)
  assert.equal(clickbaitFeatures("O que acontece a seguir...").ends_with_colon_or_ellipsis, 1)
  assert.equal(clickbaitFeatures("O que acontece a seguir").ends_with_colon_or_ellipsis, 0)
})

test("uppercase ratio, stuffing and title length outlier behave", () => {
  const caps = clickbaitFeatures("URGENTE: TUDO MUDOU AGORA")
  assert.ok(caps.uppercase_ratio > 0.9)
  const stuffed = clickbaitFeatures("Cachorro cachorro cachorro salva cachorro em incendio")
  assert.ok(stuffed.keyword_stuffing > 0.3)
  assert.equal(clickbaitFeatures("Chuva cai").title_length_outlier, 1) // too short
  assert.equal(
    clickbaitFeatures(
      "Presidente sanciona projeto de lei que altera regras do programa nacional de merenda escolar reforçada",
    ).title_length_outlier,
    0,
  )
})

test("title vs lead overlap: bait has low overlap, real news matches its lead", () => {
  const bait = clickbaitFeatures(
    "Você não vai acreditar no valor desta moeda rara",
    "Colecionadores explicam os critérios que fazem uma moeda antiga valer mais que o valor de face em leilões.",
  )
  const news = clickbaitFeatures(
    "Exportações de café batem recorde histórico em 2026",
    "As exportações de café bateram recorde em 2026: o volume embarcado superou quarenta milhões de sacas e gerou receita de nove bilhões de dólares.",
  )
  assert.ok(bait.low_title_lead_overlap > news.low_title_lead_overlap)
  assert.equal(clickbaitFeatures("Título qualquer", "").low_title_lead_overlap, 0) // no body: neutral
  assert.equal(clickbaitFeatures("Título qualquer", "curto").short_body, 1)
})

test("the trained weights separate the labelled patterns", () => {
  const bait = scoreClickbait(
    "Você não vai acreditar no que este cachorro fez no casamento",
    "Autoridades locais informaram que os detalhes completos serão divulgados em uma coletiva ainda nesta semana.",
  )
  const news = scoreClickbait(
    "Banco Central mantém taxa de juros em 10,5% ao ano",
    "O comitê de política monetária avaliou os indicadores de inflação e atividade econômica antes da decisão unânime desta quarta-feira.",
  )
  assert.ok(bait.isClickbait, `bait score ${bait.score}`)
  assert.ok(!news.isClickbait, `news score ${news.score}`)
  assert.ok(bait.score > news.score)
  // Signals are feature names, at most 3, strongest first.
  assert.ok(bait.signals.length > 0 && bait.signals.length <= 3)
  for (const signal of bait.signals) {
    assert.ok(CLICKBAIT_FEATURES.includes(signal), signal)
  }
})

test("legitimate 'veja' titles are not flagged", () => {
  for (const title of [
    "Veja as fotos do novo estádio do clube",
    "Veja a receita completa do bolo de cenoura com chocolate",
    "Veja como acompanhar o jogo desta noite ao vivo",
    "Veja os horários dos ônibus no feriado prolongado",
    "Veja a programação da TV aberta nesta semana",
  ]) {
    const result = scoreClickbait(
      title,
      "A programação foi divulgada pela emissora nesta semana com os novos horários e estreias.",
    )
    assert.ok(!result.isClickbait, `${title} scored ${result.score}`)
  }
})

test("per-feed threshold derives from the current owner marks: +0.1 per 3 not-clickbait, -0.05 per 3 clickbait, clamped", () => {
  assert.equal(deriveFeedThreshold(0.35), 0.35)
  assert.equal(deriveFeedThreshold(0.35, { notClickbait: 2 }), 0.35)
  assert.ok(Math.abs(deriveFeedThreshold(0.35, { notClickbait: 3 }) - 0.45) < 1e-12)
  assert.ok(Math.abs(deriveFeedThreshold(0.35, { notClickbait: 6 }) - 0.55) < 1e-12)
  assert.equal(deriveFeedThreshold(0.9, { notClickbait: 30 }), 0.95)
  // "clickbait" marks lower the threshold by 0.05 per 3, floor 0.5.
  assert.ok(Math.abs(deriveFeedThreshold(0.57, { clickbait: 3 }) - 0.52) < 1e-12)
  assert.ok(Math.abs(deriveFeedThreshold(0.57, { clickbait: 6 }) - 0.5) < 1e-12)
  assert.equal(deriveFeedThreshold(0.57, { clickbait: 100 }), 0.5)
  // Both kinds combine; the result is a pure function of the counts, so changing or clearing a
  // mark reverses its contribution (no incremental counters).
  assert.ok(Math.abs(deriveFeedThreshold(0.57, { clickbait: 3, notClickbait: 3 }) - 0.62) < 1e-12)
  assert.equal(
    deriveFeedThreshold(0.57, { clickbait: 2, notClickbait: 3 }),
    deriveFeedThreshold(0.57, { notClickbait: 3 }),
  )
  // A custom threshold is respected end to end.
  const title = "Você não vai acreditar no que este cachorro fez"
  const strict = scoreClickbait(title, "", { threshold: 0.99 })
  assert.equal(strict.isClickbait, false)
  const loose = scoreClickbait(title, "", { threshold: 0.01 })
  assert.equal(loose.isClickbait, true)
})

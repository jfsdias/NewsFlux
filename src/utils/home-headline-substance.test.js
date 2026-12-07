/* eslint-disable import/extensions -- Native Node ESM tests import these utilities directly. */
import assert from "node:assert/strict"
import test from "node:test"

import { isThinHeadline } from "./home-headline-substance.js"

test("digest, newsletter and live-page headlines with no event are thin", () => {
  for (const title of [
    "Here's the latest.",
    "The Morning",
    "Newsletter",
    "Briefing",
    "Your Tuesday Briefing",
    "The Evening: Dec. 7",
    "Live updates",
    "Live updates: Gaza",
    "What you need to know today",
    "Resumo do dia",
    "Ao vivo",
    "Boletim da manhã",
    "Resumen de noticias",
    "En directo",
    "Lo último",
  ]) {
    assert.equal(isThinHeadline(title), true, String(title))
  }
})

test("short headlines that name an event are kept", () => {
  for (const title of [
    "Pope dies",
    "Trump wins",
    "Fed raises rates",
    "New pope elected",
    "Harbor authority closes main port after storm damage",
    "Live updates: Gaza ceasefire talks resume in Cairo",
    "Morning briefing: central bank raises rates to 5%",
    "Banco Central eleva a Selic para 15%",
    "Terremoto de magnitud 7 sacude Chile",
    "Última hora: terremoto en Chile",
    "Starred twin",
    "",
    " ".repeat(3),
    null,
    undefined,
  ]) {
    assert.equal(isThinHeadline(title), false, title)
  }
})

test("the answer for a title is the same when asked again", () => {
  assert.equal(isThinHeadline("Here's the latest."), true)
  assert.equal(isThinHeadline("Here's the latest."), true)
  assert.equal(isThinHeadline("Fed raises rates"), false)
  assert.equal(isThinHeadline("Fed raises rates"), false)
})

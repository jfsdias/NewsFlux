import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// Every shipped locale must carry exactly the keys of en-US.json, with the same polyglot
// interpolation tokens (%{name}) in every smart_count plural segment (||||) of each key.

const readLocale = (name) =>
  JSON.parse(readFileSync(new URL(`../locales/${name}.json`, import.meta.url), "utf8"))

const flatten = (object, prefix = "", out = {}) => {
  for (const [key, value] of Object.entries(object)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === "object" && !Array.isArray(value)) {
      flatten(value, path, out)
    } else {
      out[path] = value
    }
  }
  return out
}

const interpolationTokens = (value) =>
  [...String(value).matchAll(/%\{[^}]+\}/g)].map((match) => match[0]).toSorted()

const pluralSegments = (value) => String(value).split("||||")

const enUS = flatten(readLocale("en-US"))
const ptBR = flatten(readLocale("pt-BR"))

test("pt-BR.json has exactly the same key set as en-US.json", () => {
  assert.deepEqual(Object.keys(ptBR).toSorted(), Object.keys(enUS).toSorted())
})

test("every pt-BR value is a non-empty string", () => {
  for (const [key, value] of Object.entries(ptBR)) {
    assert.equal(typeof value, "string", key)
    assert.ok(value.trim().length > 0, `${key} is empty`)
  }
})

test("every key keeps the same interpolation tokens per plural segment in pt-BR as in en-US", () => {
  for (const [key, enValue] of Object.entries(enUS)) {
    const enSegments = pluralSegments(enValue)
    const ptSegments = pluralSegments(ptBR[key])
    assert.equal(ptSegments.length, enSegments.length, `${key} plural segment count differs`)
    for (const [index, enSegment] of enSegments.entries()) {
      assert.deepEqual(
        interpolationTokens(ptSegments[index]),
        interpolationTokens(enSegment),
        `${key} plural segment ${index} interpolation tokens differ`,
      )
    }
  }
})

test("every shipped locale file parses and matches the en-US key set", () => {
  for (const name of ["pt-BR"]) {
    const locale = flatten(readLocale(name))
    assert.deepEqual(Object.keys(locale).toSorted(), Object.keys(enUS).toSorted(), name)
  }
})

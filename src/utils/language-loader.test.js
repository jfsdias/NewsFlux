import assert from "node:assert/strict"
import { test } from "node:test"

/* eslint-disable import/extensions -- Node's native ESM runner requires explicit extensions. */
import { createLanguageLoader, resolveLanguage } from "./language-loader.js"
/* eslint-enable import/extensions */

const deferred = () => {
  let resolvePromise
  const promise = new Promise((resolve) => {
    resolvePromise = resolve
  })
  return { promise, resolve: resolvePromise }
}

const failingPtLoadPhrases = async (language) => {
  if (language === "pt-BR") {
    throw new Error("missing locale file")
  }
  return { greeting: "Hello" }
}

const echoLoadPhrases = async (language) => ({ key: language })

test("a fast pt-BR -> en-US switch ignores the late pt-BR result when en-US resolves first", async () => {
  const ptLoad = deferred()
  const enLoad = deferred()
  const loadPhrases = (language) => (language === "pt-BR" ? ptLoad.promise : enLoad.promise)
  const published = []
  const load = createLanguageLoader({ loadPhrases, publish: (result) => published.push(result) })

  const ptPromise = load("pt-BR")
  const enPromise = load("en-US")

  // en-US resolves while the pt-BR load is still in flight.
  enLoad.resolve({ greeting: "Hello" })
  assert.deepEqual(await enPromise, { language: "en-US", phrases: { greeting: "Hello" } })

  // The late pt-BR resolution must be ignored, not published.
  ptLoad.resolve({ greeting: "Olá" })
  assert.equal(await ptPromise, null)

  assert.deepEqual(published, [{ language: "en-US", phrases: { greeting: "Hello" } }])
})

test("a language that fails to load publishes the en-US fallback as a whole", async () => {
  const consoleError = console.error
  console.error = () => {}
  try {
    const published = []
    const load = createLanguageLoader({
      loadPhrases: failingPtLoadPhrases,
      publish: (result) => published.push(result),
    })

    const result = await load("pt-BR")
    assert.deepEqual(result, { language: "en-US", phrases: { greeting: "Hello" } })
    assert.deepEqual(published, [result])
  } finally {
    console.error = consoleError
  }
})

test("resolveLanguage returns the requested language when its phrases load", async () => {
  assert.deepEqual(await resolveLanguage("pt-BR", echoLoadPhrases), {
    language: "pt-BR",
    phrases: { key: "pt-BR" },
  })
})

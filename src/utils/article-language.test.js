/* eslint import/extensions: off -- Native Node ESM tests require explicit file extensions. */
import assert from "node:assert/strict"
import test from "node:test"

import detectArticleLanguage from "./article-language.js"

const english =
  "<p>The company said that it is working with the team to ship the update, and the results are in line with what was expected for this quarter. It was not the first time that the plan had changed.</p>"
const portuguese =
  "<p>A empresa disse que está trabalhando com a equipe para lançar a atualização, e os resultados estão em linha com o que era esperado para o trimestre. Não foi a primeira vez que o plano mudou, mas também não será a última.</p>"
const german =
  "<p>Die Firma sagte, dass der Plan nicht mehr gilt und die Ergebnisse mit dem Team von der Leitung auf eine neue Weise geprüft werden, weil es sich um eine Frage handelt, die auch für den Markt wichtig ist und von allen gesehen wird.</p>"

test("detects clearly written English, Portuguese and German", () => {
  assert.equal(detectArticleLanguage(english), "en")
  assert.equal(detectArticleLanguage(portuguese), "pt")
  assert.equal(detectArticleLanguage(german), "de")
})

test("ignores markup and entities when scoring", () => {
  assert.equal(detectArticleLanguage(`<style>.the{}</style>${portuguese}`), "pt")
})

test("answers null for short, empty or non-text input", () => {
  assert.equal(detectArticleLanguage("Hello"), null)
  assert.equal(detectArticleLanguage(""), null)
  assert.equal(detectArticleLanguage(), null)
  assert.equal(detectArticleLanguage("日本語の記事です。これは短い文章です。"), null)
})

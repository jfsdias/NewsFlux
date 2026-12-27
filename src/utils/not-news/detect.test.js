import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { detectNotNews } from "./detect.js" // eslint-disable-line import/extensions
import { NOT_NEWS_KINDS, SECTIONS, TAGS } from "./rules.js" // eslint-disable-line import/extensions

const examples = readFileSync(
  new URL("../../../research/not-news/examples.jsonl", import.meta.url),
  "utf8",
)
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))

const detect = ({ title, url = "https://site.example/a/b", ...rest }) =>
  detectNotNews({ title, url, ...rest })
const kindOf = (entry) => detect(entry)?.kind ?? null

test("every example gets the answer the set records, limits included", () => {
  for (const { kind, title, url, lead, limit = false } of examples) {
    const found = kindOf({ title, url, content: lead })
    if (kind === "news") {
      assert.equal(found !== null, limit, `news: ${title}`)
    } else if (kind !== "evergreen") {
      assert.equal(found !== kind, limit, `${kind}: ${title}`)
    }
  }
})

test("news is set aside only where the site itself files it under offers, ads or guides", () => {
  const news = examples.filter(({ kind }) => kind === "news")
  const wrong = news.filter(({ limit }) => limit)
  assert.ok(news.length >= 200)
  assert.ok(wrong.length <= 11)
  for (const { title, url, lead } of wrong) {
    const { reasons } = detect({ title, url, content: lead })
    assert.deepEqual([...new Set(reasons.map(({ code }) => code))], ["section"], title)
  }
})

test("the last part of an address is the story's name, not its section", () => {
  const title = "Arrecadação do ano é a maior da série"
  assert.equal(kindOf({ title, url: "https://site.example/economia/loterias" }), null)
  assert.equal(kindOf({ title, url: "https://site.example/loterias/2026/arrecadacao" }), "lottery")
})

test("a redirect address is read by the address it leads to", () => {
  const title = "Mancha de café na camisa"
  const url = "https://redir.example/online/*https://site.example/tutoriais/mancha.shtml"
  assert.deepEqual(detect({ title, url }), {
    kind: "guide",
    reasons: [{ code: "section", value: "/tutoriais/" }],
  })
})

test("labels and signatures of the site itself are evidence", () => {
  const title = "Uma nova forma de organizar a rotina"
  assert.deepEqual(detect({ title, tags: ["Tecnologia", "Publieditorial"] }), {
    kind: "sponsored",
    reasons: [{ code: "tag", value: "Publieditorial" }],
  })
  assert.equal(kindOf({ title, author: "Sponsored Post" }), "sponsored")
  assert.equal(kindOf({ title, author: "Ana Sponsor" }), null)
  assert.equal(kindOf({ title, tags: ["Ofertas"] }), "deal")
})

test("a paid story says so in its text; a site's note on shop links does not count", () => {
  const title = "Uma nova forma de organizar a rotina"
  const paid = "<p>Texto.</p><p>Este conteúdo é patrocinado e produzido pela marca.</p>"
  const note = "<p>Texto.</p><p>We may earn a commission from links on this page.</p>"
  assert.equal(kindOf({ title, content: paid }), "sponsored")
  assert.equal(kindOf({ title, content: note }), null)
  assert.equal(
    kindOf({ title, content: `${"<p>Texto longo.</p>".repeat(400)}${paid}` }),
    "sponsored",
  )
})

test("a price in the title and a shop link in the text make an offer together, not apart", () => {
  const link = '<a href="https://www.amzn.to/abc">loja</a>'
  assert.deepEqual(detect({ title: "Relógio esportivo por R$ 499", content: link }), {
    kind: "deal",
    reasons: [{ code: "links", value: "amzn.to" }],
  })
  assert.equal(kindOf({ title: "Relógio esportivo por R$ 499" }), null)
  assert.equal(kindOf({ title: "Relógio esportivo ganha nova cor", content: link }), null)
  assert.equal(
    kindOf({
      title: "Carro novo por R$ 90 mil",
      content: '<a href="https://shop.example/a">x</a>',
    }),
    null,
  )
})

test("an event keeps its story as news, but never a draw", () => {
  assert.equal(kindOf({ title: "Polícia investiga fraude em bolão da Mega-Sena" }), null)
  assert.equal(kindOf({ title: "Resultado da Mega-Sena sai após disputa na Justiça" }), "lottery")
})

test("the first kind that fits wins and brings only its own reasons", () => {
  const entry = {
    title: "Fone com 40% OFF: como escolher",
    url: "https://site.example/publieditorial/fone",
  }
  assert.deepEqual(detect(entry), {
    kind: "sponsored",
    reasons: [{ code: "section", value: "/publieditorial/" }],
  })
  assert.equal(kindOf({ title: entry.title }), "deal")
})

test("nothing to read is news, never an error", () => {
  for (const entry of [undefined, null, {}, { title: "" }, { title: 5, url: null, tags: "x" }]) {
    assert.equal(detectNotNews(entry), null)
  }
  assert.equal(kindOf({ title: "Uma história qualquer", url: "not an address" }), null)
})

test("the tables name known kinds and are written folded", () => {
  for (const table of [SECTIONS, TAGS]) {
    for (const [kind, names] of Object.entries(table)) {
      assert.ok(NOT_NEWS_KINDS.includes(kind))
      for (const name of names) {
        assert.equal(name, name.toLowerCase().normalize("NFKD").replaceAll(/\p{M}/gu, ""))
      }
    }
  }
})

test("a long list is read fast enough to run while it is drawn", () => {
  const content = `${"<p>Texto da matéria com alguns links.</p>".repeat(300)}<a href="https://x.example/1">x</a>`
  const entries = Array.from({ length: 1000 }, (_, index) => ({
    title: `${examples[index % examples.length].title} ${index}`,
    url: `https://site.example/a/${index}`,
    content,
  }))
  const start = performance.now()
  for (const entry of entries) {
    detectNotNews(entry)
  }
  assert.ok(performance.now() - start < 1500)
})

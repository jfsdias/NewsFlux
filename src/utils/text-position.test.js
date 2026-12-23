import assert from "node:assert/strict"
import test, { after } from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { findReadingLine, getReadingLineScrollTop } = await dom.load("/src/utils/text-position.js")

after(() => dom.close())

const ROW = 20

/** An article whose paragraphs, code and controls are one row each, scrolled to `scrollTop`. */
const open = (html, scrollTop = 0) => {
  const body = document.createElement("div")
  body.innerHTML = html
  const rows = [...body.querySelectorAll("p, pre, button, span, figure")]
  document.body.replaceChildren(body)
  body.getBoundingClientRect = () => ({ top: -scrollTop })
  document.createRange = () => {
    let row = -1
    return {
      setStart: (node) => {
        row = rows.findIndex((element) => element.contains(node))
      },
      setEnd: () => {},
      getBoundingClientRect: () => ({ top: row * ROW - scrollTop, height: ROW }),
    }
  }
  return [{ scrollTop, getBoundingClientRect: () => ({ top: 0 }) }, body]
}

test("TEXT-POSITION: the same words come back when photos or markup change the layout", () => {
  const line = findReadingLine(...open("<p>One two</p><p>three four</p><p>five</p>", ROW + 5))
  assert.deepEqual(line, { text: "One two".length, gap: -5 })

  const reopened = open(
    "<figure></figure><div><p>One <b>two</b></p></div><figure></figure><p>three <i>four</i></p>",
  )
  assert.equal(getReadingLineScrollTop(...reopened, line), 3 * ROW + 5)
})

test("TEXT-POSITION: controls and code blocks, which change after they load, are not counted", () => {
  const code = '<div class="deferred-code-block"><pre>code</pre></div>'
  const line = findReadingLine(...open(`<p>Before</p>${code}<p>After</p>`, 2 * ROW))
  assert.deepEqual(line, { text: "Before".length, gap: 0 })

  const loaded =
    '<p>Before</p><div class="code-block-container"><span>1 2 3</span><pre>code</pre></div><button>Preview</button><p>After</p>'
  assert.equal(getReadingLineScrollTop(...open(loaded), line), 4 * ROW)
  assert.equal(findReadingLine(...open(loaded, 2 * ROW)), null)
})

test("TEXT-POSITION: no line above the article's text, without text, or past its end", () => {
  assert.equal(findReadingLine(...open("<p>Below the title</p>", -300)), null)
  assert.equal(findReadingLine(...open("<figure></figure>")), null)
  const [scroller, body] = open("<p>Short</p>")
  assert.equal(findReadingLine(scroller, null), null)
  assert.equal(getReadingLineScrollTop(scroller, body, { text: 5, gap: 0 }), null)
  assert.equal(getReadingLineScrollTop(scroller, null, { text: 0, gap: 0 }), null)
})

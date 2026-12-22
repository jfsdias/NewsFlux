import assert from "node:assert/strict"
import test from "node:test"

const { findScrollAnchor, findTextAnchor, getAnchoredScrollTop } = await import(
  new URL("scroll-anchor.js", import.meta.url)
)

const block = (top, height) => ({
  getBoundingClientRect: () => ({ top, bottom: top + height, height }),
})

const scrollerWith = (blocks, { top = 100, scrollTop = 0 } = {}) => ({
  scrollTop,
  getBoundingClientRect: () => ({ top }),
  querySelectorAll: () => blocks,
})

test("SCROLL-ANCHOR: the block crossing the top edge is chosen with its fraction", () => {
  const blocks = [block(20, 60), block(80, 100), block(180, 50)]
  const anchor = findScrollAnchor(scrollerWith(blocks), ".block")

  assert.equal(anchor.element, blocks[1])
  assert.equal(anchor.fraction, 0.2)
})

test("SCROLL-ANCHOR: nothing to anchor on returns null", () => {
  assert.equal(findScrollAnchor(scrollerWith([block(0, 50)]), ".block"), null)
})

test("SCROLL-ANCHOR: the same spot is restored after the block reflows", () => {
  const anchor = { element: block(60, 200), fraction: 0.5 }

  // The block now starts 40px above the edge and is 200px tall: its midpoint is 60px below it.
  const scroller = scrollerWith([], { top: 100, scrollTop: 300 })
  assert.equal(getAnchoredScrollTop(scroller, anchor), 300 + (60 - 100) + 100)
})

// Text laid out in lines of `columns` characters, 24px each; white space has no box, as when it
// collapses. Every measurement counts, so a search that stops advancing fails instead of hanging.
const withTextLayout = (columns, run) => {
  const { document: previousDocument, NodeFilter: previousFilter } = globalThis
  let reads = 0
  const layout = { edge: 0 }
  globalThis.NodeFilter = { SHOW_TEXT: 4 }
  globalThis.document = {
    createTreeWalker: (element) => {
      const nodes = [...element.nodes]
      return { nextNode: () => nodes.shift() ?? null }
    },
    createRange: () => {
      let start = null
      return {
        setStart: (node, offset) => {
          start = { node, offset }
        },
        setEnd: () => {},
        getBoundingClientRect: () => {
          reads += 1
          assert.ok(reads < 200, "the search does not advance")
          const visible = start.node.data[start.offset].trim() !== ""
          const top = Math.floor(start.offset / columns) * 24 - layout.edge
          return { top, height: visible ? 24 : 0 }
        },
      }
    },
  }
  try {
    run((data, edge) => {
      reads = 0
      layout.edge = edge
      const element = { nodes: [{ data, length: data.length }] }
      return findTextAnchor(scrollerWith([], { top: 0 }), element)
    })
  } finally {
    globalThis.document = previousDocument
    globalThis.NodeFilter = previousFilter
  }
}

test("SCROLL-ANCHOR: the line at the edge is found through emoji and runs of spaces", () => {
  const texts = [
    "a\u{1F600}b",
    "\u{1F600}".repeat(40),
    `one \u{1F600}${" ".repeat(60)}two \u{1F680} three`,
    `\n      ${"word \u{1F469}\u200D\u{1F680} ".repeat(20)}\n   `,
    "x",
    "plain words ".repeat(30),
  ]
  for (const columns of [1, 2, 7, 10]) {
    withTextLayout(columns, (find) => {
      for (const data of texts) {
        const lines = Math.ceil(data.trimEnd().length / columns)
        for (let line = 0; line < lines; line += 1) {
          const anchor = find(data, line * 24)
          if (anchor) {
            assert.ok(anchor.top >= -12, JSON.stringify({ data, columns, line, anchor }))
            assert.notEqual(data[anchor.offset].trim(), "")
            // Nothing visible lies between the edge and the line found.
            assert.equal(
              data
                .slice(line * columns, anchor.offset)
                .trim()
                .slice(2),
              "",
            )
          } else {
            assert.ok(data.trimEnd().length - line * columns <= 2)
          }
        }
        assert.equal(find(data, 1e6), null)
      }
    })
  }
})

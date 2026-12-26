import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

import { parseDocument } from "htmlparser2"

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null
    if (specifier.startsWith("@/")) {
      target = path.resolve(sourceRoot, specifier.slice(2))
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !path.extname(specifier)
    ) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    }

    if (target) {
      if (!path.extname(target)) {
        target += ".js"
      }
      if (existsSync(target)) {
        return nextResolve(pathToFileURL(target).href, context)
      }
    }

    return nextResolve(specifier, context)
  },
})

const NODE_TYPE = { ELEMENT_NODE: 1, TEXT_NODE: 3 }
globalThis.Node ??= NODE_TYPE

const matchesSingleSelector = (element, selector) => {
  const trimmed = selector.trim()
  if (!trimmed) {
    return false
  }
  if (trimmed === "*") {
    return true
  }
  const attrMatch = /^([a-z\d*]+)?\[([a-z\d_-]+)(?:=['"]?([^'"\]]+)['"]?)?\]$/i.exec(trimmed)
  if (attrMatch) {
    const [, tag, attrName, attrVal] = attrMatch
    if (tag && tag !== "*" && element.tagName.toLowerCase() !== tag.toLowerCase()) {
      return false
    }
    if (!element.hasAttribute(attrName)) {
      return false
    }
    return attrVal === undefined ? true : element.getAttribute(attrName) === attrVal
  }
  return element.tagName.toLowerCase() === trimmed.toLowerCase()
}

const matchesSelector = (element, selector) =>
  selector.split(",").some((part) => matchesSingleSelector(element, part))

const buildDomWrapper = (html, { onClone } = {}) => {
  const parsed = parseDocument(html)
  const doc = { body: null, documentElement: null }

  const wrapChildren = (rawChildren, parentElement) => {
    const wrapped = []
    for (const raw of rawChildren ?? []) {
      if (raw.type === "text") {
        wrapped.push({
          nodeType: NODE_TYPE.TEXT_NODE,
          nodeValue: raw.data ?? "",
          textContent: raw.data ?? "",
          parentElement,
          firstChild: null,
          nextSibling: null,
        })
        continue
      }
      if (["tag", "script", "style"].includes(raw.type)) {
        const attribs = raw.attribs ?? {}
        const element = {
          nodeType: NODE_TYPE.ELEMENT_NODE,
          tagName: raw.name.toUpperCase(),
          id: attribs.id ?? "",
          parentElement,
          ownerDocument: doc,
          firstChild: null,
          nextSibling: null,
          _children: [],
          getAttribute: (name) => (Object.hasOwn(attribs, name) ? attribs[name] : null),
          hasAttribute: (name) => Object.hasOwn(attribs, name),
          matches: (selector) => matchesSelector(element, selector),
          closest: (selector) => {
            let current = element
            while (current) {
              if (current.matches(selector)) {
                return current
              }
              current = current.parentElement
            }
            return null
          },
          querySelectorAll: (selector) => {
            const results = []
            const visit = (node) => {
              for (const child of node._children) {
                if (child.nodeType === NODE_TYPE.ELEMENT_NODE) {
                  if (child.matches(selector)) {
                    results.push(child)
                  }
                  visit(child)
                }
              }
            }
            visit(element)
            return results
          },
          querySelector: (selector) => {
            const matches = element.querySelectorAll(selector)
            return matches[0] ?? null
          },
          cloneNode: () => {
            onClone?.()
            return element
          },
        }
        Object.defineProperty(element, "textContent", {
          get() {
            return element._children.map((child) => child.textContent).join("")
          },
        })
        element._children = wrapChildren(raw.children, element)
        wrapped.push(element)
      }
    }
    for (let i = 0; i < wrapped.length; i += 1) {
      wrapped[i].nextSibling = wrapped[i + 1] ?? null
    }
    return wrapped
  }

  const body = {
    nodeType: NODE_TYPE.ELEMENT_NODE,
    tagName: "BODY",
    id: "",
    parentElement: null,
    ownerDocument: doc,
    firstChild: null,
    nextSibling: null,
    _children: [],
    getAttribute: () => null,
    hasAttribute: () => false,
    matches: (selector) => matchesSelector(body, selector),
    closest: () => null,
    querySelectorAll: (selector) => {
      const results = []
      const visit = (node) => {
        for (const child of node._children) {
          if (child.nodeType === NODE_TYPE.ELEMENT_NODE) {
            if (child.matches(selector)) {
              results.push(child)
            }
            visit(child)
          }
        }
      }
      visit(body)
      return results
    },
    querySelector: (selector) => {
      const matches = body.querySelectorAll(selector)
      return matches[0] ?? null
    },
    cloneNode: () => {
      onClone?.()
      return body
    },
  }
  body._children = wrapChildren(parsed.children, body)
  body.firstChild = body._children[0] ?? null
  for (const child of body._children) {
    if (child.nodeType === NODE_TYPE.ELEMENT_NODE) {
      const linkChildren = (node) => {
        node.firstChild = node._children[0] ?? null
        for (const sub of node._children) {
          if (sub.nodeType === NODE_TYPE.ELEMENT_NODE) {
            linkChildren(sub)
          }
        }
      }
      linkChildren(child)
    }
  }
  doc.body = body
  doc.documentElement = body
  doc.querySelectorAll = (selector) => body.querySelectorAll(selector)
  doc.querySelector = (selector) => body.querySelector(selector)
  return doc
}

let cloneCount = 0
globalThis.DOMParser = class {
  parseFromString(html) {
    return buildDomWrapper(html, {
      onClone: () => {
        cloneCount += 1
      },
    })
  }
}

const { default: prepareEntry } = await import(
  pathToFileURL(path.join(sourceRoot, "utils/entry-presentation.js")).href
)

test("prepareEntry skips eager heading extraction by default and computes when requested", () => {
  const entry = {
    id: 1,
    title: "Test article",
    author: "Desk",
    content:
      "<h2>First section</h2><p>Researchers published a detailed account of the project after testing.</p>",
    enclosures: [],
  }

  const batchPrepared = prepareEntry(entry)
  assert.equal(batchPrepared.headings, undefined)
  assert.equal("headings" in batchPrepared, false)

  const readerPrepared = prepareEntry(entry, { includeHeadings: true })
  assert.deepEqual(readerPrepared.headings, [{ id: "heading-0", text: "First section", level: 2 }])
})

test("prepareEntry avoids DOM clones across <br> paragraphs, semantic blocks, and document fallback", () => {
  cloneCount = 0

  const brParagraph = prepareEntry({
    id: 2,
    title: "Weather update",
    content:
      "<p>Heavy rain hit the northern coast<br>and crews restored power across three coastal towns before noon.</p>",
    enclosures: [],
  })
  assert.equal(brParagraph.previewSource, "paragraph")
  assert.equal(
    brParagraph.previewText,
    "Heavy rain hit the northern coast and crews restored power across three coastal towns before noon.",
  )

  assert.equal(brParagraph.previewLongText, brParagraph.previewText)

  const [first, second] = [
    "Engineers closed the old bridge on Monday after finding three cracked beams under its deck.",
    "Traffic now goes through the northern tunnel, where the wait reached forty minutes at noon.",
  ]
  const longParagraph = prepareEntry({
    id: 5,
    title: "Bridge closed",
    content: `<p>${first} ${second} ${"The repair needs steel from two mills that are on strike and ".repeat(3)}a crane.</p>`,
    enclosures: [],
  })
  assert.equal(longParagraph.previewText, first)
  assert.equal(longParagraph.previewLongText, `${first} ${second}`)

  const semanticBlock = prepareEntry({
    id: 3,
    title: "Court ruling",
    content:
      '<div><div>Nested block ignored here</div>The court resumed its session this morning and issued a final ruling with <a href="https://example.test/doc">full details</a>.<br>Hearings continue tomorrow.</div>',
    enclosures: [],
  })
  assert.equal(semanticBlock.previewSource, "block")
  assert.match(semanticBlock.previewText, /The court resumed its session this morning/)

  const documentFallback = prepareEntry({
    id: 4,
    title: "Municipal notice",
    content:
      '<div class="newsletter-signup">Subscribe to our newsletter for the latest updates and special offers from the publication.</div>' +
      '<figure><img src="https://example.test/hero.jpg" width="1200" height="675"><figcaption>Photo credit: Agency</figcaption></figure>' +
      "City engineers confirmed that water service has returned to normal across all districts after maintenance.",
    enclosures: [],
  })
  assert.equal(documentFallback.previewSource, "document-fallback")
  assert.equal(
    documentFallback.previewText,
    "City engineers confirmed that water service has returned to normal across all districts after maintenance.",
  )
  assert.equal(cloneCount, 0)
})

test("extractCardDeck works with default runtime locale and falls back safely for invalid locale", () => {
  const entry = {
    id: 5,
    title: "Senate approves climate bill",
    content:
      "<p>Lawmakers debated amendments throughout the afternoon session. The Senate approves the climate bill after five hours of debate, sending it forward for signature.</p>",
    enclosures: [],
  }

  const defaultResult = prepareEntry(entry)
  assert.equal(defaultResult.cardDeckSource, "sentence")
  assert.equal(
    defaultResult.cardDeck,
    "The Senate approves the climate bill after five hours of debate, sending it forward for signature.",
  )
  assert.equal(defaultResult.cardDeckSentenceIndex, 2)

  const customLocaleResult = prepareEntry(entry, { locale: "en-US" })
  assert.equal(customLocaleResult.cardDeck, defaultResult.cardDeck)

  const invalidLocaleResult = prepareEntry(entry, { locale: "not_a_valid_locale_@@@" })
  assert.equal(invalidLocaleResult.cardDeck, defaultResult.cardDeck)
})

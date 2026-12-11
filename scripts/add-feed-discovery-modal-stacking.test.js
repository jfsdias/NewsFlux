import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { parseSync } from "@babel/core"

const readSource = (file) => readFileSync(new URL(file, import.meta.url), "utf8")
const parseSource = (code) =>
  parseSync(code, {
    babelrc: false,
    configFile: false,
    parserOpts: { sourceType: "module", plugins: ["jsx"] },
  }).program

// Add Feed (Main), the prompt dialog it shares with Discover and the hook holding the prompt state.
const source = readSource("../src/components/Main/Main.jsx")
const promptSource = readSource("../src/components/FeedDiscovery/FeedDiscoveryPrompt.jsx")
const hookSource = readSource("../src/hooks/useFeedDiscoveryPrompt.js")
const mainCss = readFileSync(new URL("../src/components/Main/Main.css", import.meta.url), "utf8")

const ast = parseSource(source)
const promptAst = parseSource(promptSource)
const hookAst = parseSource(hookSource)

const walk = (node, visitor) => {
  if (!node || typeof node !== "object") {
    return
  }

  if (Array.isArray(node)) {
    for (const child of node) {
      walk(child, visitor)
    }
    return
  }

  if (typeof node.type === "string") {
    visitor(node)
  }

  for (const [key, value] of Object.entries(node)) {
    if (!new Set(["loc", "leadingComments", "innerComments", "trailingComments"]).has(key)) {
      walk(value, visitor)
    }
  }
}

const jsxName = (node) => (node?.type === "JSXIdentifier" ? node.name : "")

const getAttribute = (element, attributeName) =>
  element.openingElement.attributes.find(
    (attribute) => attribute.type === "JSXAttribute" && jsxName(attribute.name) === attributeName,
  )

const getZIndex = (element, attributeName) => {
  const object = getAttribute(element, attributeName)?.value?.expression
  const property = object?.properties?.find((candidate) => candidate.key?.name === "zIndex")
  return property?.value?.value
}

test("discovery modal stacks both mask and wrapper above Add Feed", () => {
  let discoveryModal
  walk(promptAst, (node) => {
    if (node.type !== "JSXElement" || jsxName(node.openingElement.name) !== "AccessibleModal") {
      return
    }

    const className = getAttribute(node, "className")?.value?.value
    if (className === "add-feed-discovery-modal") {
      discoveryModal = node
    }
  })

  assert.ok(discoveryModal, "the feed discovery prompt uses AccessibleModal")
  const maskZIndex = getZIndex(discoveryModal, "maskStyle")
  const wrapperZIndex = getZIndex(discoveryModal, "wrapStyle")

  assert.ok(maskZIndex > 1000, "the discovery mask must cover the parent Add Feed mask")
  assert.ok(wrapperZIndex > maskZIndex, "the discovery wrapper must render above its mask")
  assert.match(
    mainCss,
    /@media screen and \(max-width: 768px\)[\s\S]*?\.add-feed-discovery-modal\s*\{[^}]*width: calc\(100% - 16px\);[^}]*max-width: 400px;/,
    "the discovery modal must fit the narrow viewport without clipping its actions",
  )
})

test("discovery trigger is focused before the child modal opens", () => {
  let triggerRef
  let triggerButton
  let discoverHandler

  walk(ast, (node) => {
    if (node.type === "VariableDeclarator" && node.id?.name === "discoveryTriggerRef") {
      triggerRef = node
    }

    if (node.type === "VariableDeclarator" && node.id?.name === "handleDiscoverFromWebsite") {
      discoverHandler = node.init
    }

    if (node.type !== "JSXElement" || jsxName(node.openingElement.name) !== "Button") {
      return
    }

    if (getAttribute(node, "className")?.value?.value === "add-feed-discover-trigger") {
      triggerButton = node
    }
  })

  assert.ok(triggerRef, "Add Feed keeps a ref to the discovery trigger")
  assert.equal(triggerRef.init?.callee?.name, "useRef")
  assert.ok(triggerButton, "the Find feeds from website button exists")
  assert.equal(
    getAttribute(triggerButton, "ref")?.value?.expression?.name,
    "discoveryTriggerRef",
    "the trigger ref is attached to Find feeds from website",
  )
  assert.equal(
    getAttribute(triggerButton, "disabled")?.value?.expression?.name,
    "feedModalLoading",
    "discovery loading must not natively disable the focus restoration target",
  )
  assert.ok(discoverHandler, "the discovery handler exists")

  const handlerSource = source.slice(discoverHandler.start, discoverHandler.end)
  const earlyFocusIndex = handlerSource.indexOf(
    "discoveryTriggerRef.current?.focus({ preventScroll: true })",
  )
  const loadingIndex = handlerSource.indexOf("setDiscoveryLoading(true)")
  assert.ok(earlyFocusIndex !== -1, "the validated trigger receives focus before discovery starts")
  assert.ok(loadingIndex > earlyFocusIndex, "the trigger focus precedes the loading state")
  assert.match(
    handlerSource,
    /discoveryTriggerRef\.current\?\.focus\(\{\s*preventScroll:\s*true\s*\}\)\s*return resolveDiscoveryCandidate\(candidates\)/,
    "the trigger is focused immediately before opening the child modal",
  )
  assert.doesNotMatch(
    handlerSource,
    /discoveryModalOwnsFocus|requestAnimationFrame/,
    "focus restoration uses the existing AccessibleModal mechanism without a parallel focus lifecycle",
  )

  let addFeedModal
  let discoveryModal
  let promptElement
  walk(ast, (node) => {
    if (node.type !== "JSXElement") {
      return
    }
    if (jsxName(node.openingElement.name) === "FeedDiscoveryPrompt") {
      promptElement = node
    }
    if (jsxName(node.openingElement.name) !== "AccessibleModal") {
      return
    }

    const className = getAttribute(node, "className")?.value?.value
    if (className === "add-feed-modal") {
      addFeedModal = node
    }
  })
  walk(promptAst, (node) => {
    if (
      node.type === "JSXElement" &&
      jsxName(node.openingElement.name) === "AccessibleModal" &&
      getAttribute(node, "className")?.value?.value === "add-feed-discovery-modal"
    ) {
      discoveryModal = node
    }
  })

  assert.ok(addFeedModal, "the Add Feed dialog uses AccessibleModal")
  assert.equal(
    getAttribute(addFeedModal, "autoFocus"),
    undefined,
    "the parent modal keeps its existing focus policy",
  )
  assert.equal(
    getAttribute(addFeedModal, "focusLock"),
    undefined,
    "the parent modal keeps its existing focus-lock policy",
  )
  assert.ok(discoveryModal, "the candidate dialog uses AccessibleModal")
  assert.equal(
    getAttribute(discoveryModal, "fallbackFocusSelector")?.value?.expression?.name,
    "fallbackFocusSelector",
    "the shared child dialog restores focus to the selector its caller names",
  )
  assert.equal(
    getAttribute(promptElement, "fallbackFocusSelector")?.value?.value,
    ".add-feed-discover-trigger",
    "Add Feed's child dialog restores focus to the discovery trigger",
  )
})

test("discovery prompt content stays intact until the child modal finishes closing", () => {
  let resolveCandidate
  let finishPrompt
  let afterClose
  let discoveryModal
  let discoveryTrigger

  walk(hookAst, (node) => {
    if (node.type === "VariableDeclarator") {
      switch (node.id?.name) {
        case "resolveDiscoveryCandidate": {
          resolveCandidate = node.init
          break
        }
        case "finishDiscoveryPrompt": {
          finishPrompt = node.init
          break
        }
        case "handleDiscoveryPromptAfterClose": {
          afterClose = node.init
          break
        }
        default: {
          break
        }
      }
    }
  })
  walk(promptAst, (node) => {
    if (
      node.type === "JSXElement" &&
      jsxName(node.openingElement.name) === "AccessibleModal" &&
      getAttribute(node, "className")?.value?.value === "add-feed-discovery-modal"
    ) {
      discoveryModal = node
    }
  })
  let promptElement
  walk(ast, (node) => {
    if (node.type !== "JSXElement") {
      return
    }
    if (jsxName(node.openingElement.name) === "FeedDiscoveryPrompt") {
      promptElement = node
    }
    if (
      jsxName(node.openingElement.name) === "Button" &&
      getAttribute(node, "className")?.value?.value === "add-feed-discover-trigger"
    ) {
      discoveryTrigger = node
    }
  })

  assert.ok(resolveCandidate, "discovery candidates create a prompt for the child modal")
  assert.match(
    hookSource.slice(resolveCandidate.start, resolveCandidate.end),
    /setDiscoveryPrompt\(\{[^}]*candidates,[^}]*mode[:,][^}]*visible:\s*true/s,
    "the prompt stores its mode, candidates, and visible state together",
  )

  assert.ok(finishPrompt, "the prompt has a single close handler")
  const finishSource = hookSource.slice(finishPrompt.start, finishPrompt.end)
  assert.match(
    finishSource,
    /setDiscoveryPrompt\(\(current\)\s*=>\s*\(current\s*\?\s*\{\s*\.\.\.current,\s*visible:\s*false\s*\}\s*:\s*current\)\)/,
    "closing hides the prompt while retaining its original content",
  )
  assert.doesNotMatch(
    finishSource,
    /setDiscoveryPrompt\(null\)|setSelectedDiscoveryUrl\(""\)/,
    "prompt data and selection are not cleared during the exit transition",
  )
  assert.ok(
    finishSource.indexOf("resolve?.(candidate)") > finishSource.indexOf("setDiscoveryPrompt"),
    "the pending discovery resolves immediately without waiting for afterClose",
  )
  assert.doesNotMatch(finishSource, /await|afterClose/)

  assert.ok(afterClose, "the child modal cleans up after its close transition")
  const afterCloseSource = hookSource.slice(afterClose.start, afterClose.end)
  assert.match(afterCloseSource, /setDiscoveryPrompt\(null\)/)
  assert.match(afterCloseSource, /setSelectedDiscoveryUrl\(""\)/)

  assert.ok(discoveryModal, "the candidate prompt remains an AccessibleModal")
  assert.equal(
    getAttribute(discoveryModal, "visible")?.value?.expression?.callee?.name,
    "Boolean",
    "the child modal visibility is separate from prompt existence",
  )
  assert.equal(
    getAttribute(discoveryModal, "afterClose")?.value?.expression?.name,
    "onAfterClose",
    "cleanup runs only after AccessibleModal completes its exit",
  )
  assert.equal(
    getAttribute(promptElement, "onAfterClose")?.value?.expression?.name,
    "handleDiscoveryPromptAfterClose",
    "Add Feed clears its prompt from the dialog's afterClose",
  )
  assert.match(promptSource, /prompt\?\.mode === "confirm"/)
  assert.match(promptSource, /prompt\.candidates\.map\(/)
  assert.match(
    promptSource,
    /prompt\?\.mode === "confirm"\s*\?\s*"main\.add_feed_discover_single_title"/,
  )

  assert.ok(discoveryTrigger, "the existing discovery trigger remains available")
  assert.equal(
    getAttribute(discoveryTrigger, "loading")?.value?.expression?.name,
    "discoveryLoading",
    "the existing loading guard continues to prevent a second discovery click",
  )
  assert.equal(
    getAttribute(discoveryTrigger, "disabled")?.value?.expression?.name,
    "feedModalLoading",
    "the trigger remains focusable while discovery itself is loading",
  )
})

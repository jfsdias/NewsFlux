import assert from "node:assert/strict"
import test from "node:test"

import { createElement, Suspense } from "react"
import { renderToString } from "react-dom/server"

// eslint-disable-next-line import/extensions -- Node's direct unit runner requires the extension.
import createLateComponent from "./late-component.js"

const Sheet = ({ name }) => createElement("p", null, `Sheet of ${name}`)
const draw = (Component) =>
  renderToString(
    createElement(
      Suspense,
      { fallback: createElement("i", null, "Loading") },
      createElement(Component, { name: "sources" }),
    ),
  )

test("a file that is here is drawn directly, without the fallback", async () => {
  const Late = createLateComponent(async () => ({ default: Sheet }))
  await Late.preload()
  const html = draw(Late)
  assert.match(html, /Sheet of sources/u)
  assert.doesNotMatch(html, /Loading/u)
})

test("before the file came, the fallback holds its place and the file is asked for", () => {
  let asked = 0
  const Late = createLateComponent(async () => {
    asked += 1
    return { default: Sheet }
  })
  assert.match(draw(Late), /Loading/u)
  assert.equal(asked, 1)
})

test("a file that could not be fetched beforehand leaves the component as it was", async () => {
  const Late = createLateComponent(async () => {
    throw new Error("offline")
  })
  await assert.rejects(Late.preload(), /offline/u)
  assert.match(draw(Late), /Loading/u)
})

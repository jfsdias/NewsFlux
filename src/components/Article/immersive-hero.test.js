/* eslint-disable unicorn/filename-case -- sits beside the PascalCase component it serves. */
import assert from "node:assert/strict"
import test, { after, afterEach } from "node:test"

import { Fragment, useLayoutEffect } from "react"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Node ESM test support lives in scripts.
import { createDomHarness } from "#scripts/support/dom-harness.js"

const dom = await createDomHarness()
const { act, createElement, load, render, window } = dom
const { default: ImmersiveHero } = await load("/src/components/Article/ImmersiveHero.jsx")

afterEach(dom.cleanup)
after(dom.close)

const hero = (storyId, src = "https://photos.invalid/a.jpg") =>
  createElement(ImmersiveHero, { src, storyId }, "Headline")

const fail = (container) =>
  act(() => container.querySelector("img").dispatchEvent(new window.Event("error")))

// Beside the hero: the photo of story 2 is already known to be broken, and fails as soon as the story
// is in the page.
const Broken = ({ storyId }) => {
  useLayoutEffect(() => {
    if (storyId === 2) {
      document.querySelector("img").dispatchEvent(new window.Event("error"))
    }
  }, [storyId])
  return null
}

const heroAndBroken = (storyId) =>
  createElement(Fragment, null, hero(storyId), createElement(Broken, { storyId }))

const isReserved = (container) => container.querySelector("header").dataset.reserved !== undefined

test("a photo that fails at once leaves no room; one that fails late keeps it", async (t) => {
  let now = 1000
  t.mock.method(performance, "now", () => now)
  const { container, rerender } = await render(hero(1))
  await fail(container)
  assert.equal(isReserved(container), false)

  await rerender(hero(2, "https://photos.invalid/b.jpg"))
  now += 400
  await fail(container)
  assert.equal(isReserved(container), true)
})

test("each story has its own first moment, also with the photo of the one before", async (t) => {
  let now = 1000
  t.mock.method(performance, "now", () => now)
  const { container, rerender } = await render(hero(1))
  now += 400
  await fail(container)
  assert.equal(isReserved(container), true)

  await rerender(hero(2))
  assert.ok(container.querySelector("img"), "the next story tries the photo again")
  await fail(container)
  assert.equal(isReserved(container), false)
})

test("the first moment is counted before the paint, not some time after it", async (t) => {
  let now = 1000
  t.mock.method(performance, "now", () => now)
  const { container, rerender } = await render(heroAndBroken(1))
  now += 400
  await rerender(heroAndBroken(2))
  assert.equal(container.querySelector("header").dataset.image, "none")
  assert.equal(isReserved(container), false)
})

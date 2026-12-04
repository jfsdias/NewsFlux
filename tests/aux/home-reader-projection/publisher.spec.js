/* eslint-disable unicorn/no-await-expression-member */
import { expect, test } from "@playwright/test"

test("publishes only real projection or subscriber transitions", async ({ page }) => {
  await page.goto("/scripts/tests/home-reader-projection.html")
  const render = (projection, callback) =>
    page.evaluate(
      ([value, name]) => globalThis.renderProjection(value, name),
      [projection, callback],
    )
  const calls = () => page.evaluate(() => globalThis.projectionCalls())
  const a = { requestKey: "a", sessionRevision: 1, highlightIds: [1, 2], recentIds: [3, 4] }
  const changed = [
    { ...a, requestKey: "b" },
    { ...a, sessionRevision: 2 },
    { ...a, highlightIds: [2, 1] },
    { ...a, recentIds: [3, 5] },
  ]
  await render(null, "a")
  await expect.poll(async () => (await calls()).length).toBe(1)
  await render(a, "a")
  await expect.poll(async () => (await calls()).length).toBe(2)
  await render(structuredClone(a), "a")
  await page.waitForTimeout(100)
  expect(await calls()).toHaveLength(2)
  for (const value of changed) {
    await render(value, "a")
    await expect.poll(async () => (await calls()).at(-1).projection).toEqual(value)
  }
  await render(null, "a")
  await expect.poll(async () => (await calls()).at(-1).projection).toBeNull()
  const beforeRemoval = (await calls()).length
  await render(null, "none")
  await page.waitForTimeout(100)
  expect(await calls()).toHaveLength(beforeRemoval)
  await render(null, "a")
  await expect.poll(async () => (await calls()).length).toBe(beforeRemoval + 1)
  await render(null, "b")
  await expect.poll(async () => (await calls()).at(-1).callback).toBe("b")
  expect(await calls()).toHaveLength(beforeRemoval + 2)
})

import { expect, test } from "./support/fixtures.js"

/*
 * AT-REST — a page nobody touches draws nothing: an animation without an end keeps the screen
 * drawing 60 times a second, also when it is out of sight.
 */

// What still moves without an end, by the name of its animation.
const endless = (page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter(
        ({ effect, playState, timeline }) =>
          timeline === document.timeline &&
          playState === "running" &&
          effect.getComputedTiming().endTime === Infinity,
      )
      .map(({ animationName, effect }) => `${animationName} on ${effect.target.classList}`),
  )

test("AT-REST-1-420: a page at rest has no animation without an end", async ({ openApp }) => {
  const { page } = await openApp({ path: null, width: 420, height: 912, touch: true })
  for (const path of ["/", "/all", "/sources", "/discover", "/all/entry/1"]) {
    await page.goto(path)
    await expect(page.locator("main :is(h1, h2, h3):visible").first()).toBeVisible()
    if (!["/sources", "/discover"].includes(path)) {
      await expect(page.locator(".load-more-container")).toBeAttached()
    }
    await expect.poll(() => endless(page), path).toEqual([])
  }
})

test("AT-REST-2-420: the end of the list turns while the next page is on its way", async ({
  openApp,
}) => {
  const { page } = await openApp({ path: "/all", width: 420, height: 912, touch: true })
  const end = page.locator(".load-more-container")
  await expect(end).toHaveAttribute("aria-busy", "false")

  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await page.context().route(/before_entry_id=/, async (route) => {
    await held
    await route.continue()
  })
  await expect(async () => {
    await end.evaluate((node) => node.scrollIntoView({ behavior: "instant" }))
    await expect(end).toHaveAttribute("aria-busy", "true", { timeout: 500 })
  }).toPass()
  expect(await endless(page)).toEqual([expect.stringContaining("arco-loading-circle")])

  release()
  await expect.poll(() => endless(page)).toEqual([])
})

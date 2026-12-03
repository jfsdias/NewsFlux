import { expect, test } from "@playwright/test"

test("list cards retry, exhaust and reset covers", async ({ page }) => {
  await page.setViewportSize({ width: 884, height: 1104 })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  const image = page.locator(".card-thumbnail img")
  await expect(image).toHaveAttribute("src", /valid-hero\.svg$/)
  await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole("button", { name: "Exhaust" }).click()
  await expect(image).toHaveCount(0)
  await page.getByRole("button", { name: "New entry" }).click()
  await expect(image).toHaveAttribute("src", /valid-hero\.svg$/)
  await page.getByRole("button", { name: "Changed candidates" }).click()
  await expect(image).toHaveAttribute("src", /valid-horizontal\.svg$/)
  await page.getByRole("button", { name: "Remount" }).click()
  await expect(image).toHaveAttribute("src", /valid-hero\.svg$/)
  await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
})

test("picture sources follow media and type when the viewport changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Responsive" }).click()
  const image = page.locator(".card-thumbnail img")
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
  await page.setViewportSize({ width: 1200, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
})

test("grid uses native picture selection across resize", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Responsive" }).click()
  await page.getByRole("button", { name: "Toggle grid" }).click()
  const image = page.locator(".grid-card-cover")
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
  await page.setViewportSize({ width: 1200, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
})

test("picture candidates reject unsafe URLs", async ({ page }) => {
  await page.goto("/scripts/tests/list-cover-fallback.html")
  const candidates = await page.evaluate(async () => {
    const prepareEntry = globalThis.__prepareEntry
    return prepareEntry({
      id: 42,
      title: "Test",
      enclosures: [],
      content: `<picture><source srcset="javascript:alert(1) 2000w, data:image/png;base64,AAAA 1x, https://example.test/tracker.gif 1200w, https://example.test/ok.jpg 800w"><img src="https://example.test/fallback.jpg" width="800" height="450"></picture>`,
    }).coverCardCandidates
  })
  expect(JSON.stringify(candidates)).not.toContain("javascript:")
  expect(JSON.stringify(candidates)).not.toContain("AAAA")
  expect(JSON.stringify(candidates)).not.toContain("tracker.gif")
  expect(candidates[0].picture.sources[0].srcSet).toContain("https://example.test/ok.jpg")
  const trackingFallback = await page.evaluate(async () => {
    const prepareEntry = globalThis.__prepareEntry
    return prepareEntry({
      id: 43,
      title: "Test",
      enclosures: [],
      content: `<picture><source srcset="https://example.test/photo.jpg 2000w"><img src="https://example.test/tracker.gif" width="800" height="450"></picture>`,
    }).coverCardCandidates
  })
  expect(JSON.stringify(trackingFallback)).not.toContain("tracker.gif")
  expect(trackingFallback[0].picture.emptyFallback).toBe(true)
})

test("failed picture group falls back to the next editorial image in list and grid", async ({
  page,
}) => {
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Failed picture" }).click()
  const image = page.locator(".card-thumbnail img")
  await expect(image).toHaveAttribute("src", /valid-hero\.svg$/)
  await page.getByRole("button", { name: "Toggle grid" }).click()
  await expect(page.locator(".grid-card-cover")).toHaveAttribute("src", /valid-hero\.svg$/)
})

test("resize to a failed picture source falls back to the next image", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Fail after resize" }).click()
  const image = page.locator(".card-thumbnail img")
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
  await page.setViewportSize({ width: 1200, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
})

test("safe responsive srcset survives placeholder fallback and tiny width sources are rejected", async ({
  page,
}) => {
  await page.goto("/scripts/tests/list-cover-fallback.html")
  const results = await page.evaluate(async () => {
    const prepareEntry = globalThis.__prepareEntry
    const entry = (content) =>
      prepareEntry({ id: 99, title: "Test", enclosures: [], content }).coverCardCandidates
    return {
      picture: entry(
        `<picture><source media="(min-width: 1000px)" srcset="https://example.test/large.jpg 1200w"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAUEBA==" srcset="https://example.test/small.jpg 400w, https://example.test/large2.jpg 1200w" width="800" height="450"></picture>`,
      ),
      standalone: entry(
        `<img src="https://example.test/small.jpg" srcset="https://example.test/small.jpg 400w, https://example.test/large.jpg 1200w" width="800" height="450">`,
      ),
      tiny: entry(
        `<picture><source sizes="1px" srcset="https://example.test/tiny.jpg 1w, https://example.test/photo.jpg 1200w"><img src="https://example.test/photo.jpg" width="800" height="450"></picture>`,
      ),
    }
  })
  expect(results.picture[0].picture.srcSet).toContain("small.jpg")
  expect(results.standalone[0].picture.srcSet).toContain("large.jpg")
  expect(results.tiny[0].picture.sources[0].srcSet).not.toContain("tiny.jpg")
})

test("placeholder and standalone srcset follow the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  const image = page.locator(".card-thumbnail img")
  await page.getByRole("button", { name: "Placeholder" }).click()
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
  await page.setViewportSize({ width: 1200, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
  await page.getByRole("button", { name: "Standalone srcset" }).click()
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
})

test("source-only picture falls back when unmatched and retries after resize", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Source only" }).click()
  const image = page.locator(".card-thumbnail img")
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
  await page.setViewportSize({ width: 1200, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
})

test("source-only picture re-evaluates in grid without a supported matching source", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Source only" }).click()
  await page.getByRole("button", { name: "Toggle grid" }).click()
  const image = page.locator(".grid-card-cover")
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
  await page.setViewportSize({ width: 1200, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
})

test("a slow matching source does not prematurely fall back", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 844 })
  let releaseSource
  let started = false
  const gate = new Promise((resolve) => {
    releaseSource = resolve
  })
  await page.route("**/valid-horizontal.svg", async (route) => {
    started = true
    await gate
    await route.continue()
  })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Source only" }).click()
  await expect.poll(() => started).toBe(true)
  await expect(page.locator(".card-thumbnail img")).not.toHaveAttribute("src", /valid-hero\.svg$/)
  releaseSource()
  await expect
    .poll(() => page.locator(".card-thumbnail img").evaluate((img) => img.currentSrc))
    .toContain("valid-horizontal.svg")
})

test("source-only media re-evaluates when color preference changes without resizing", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Theme media" }).click()
  const image = page.locator(".card-thumbnail img")
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
  await page.emulateMedia({ colorScheme: "dark" })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
})

test("source-only responds to resize when matchMedia is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.matchMedia = undefined
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/scripts/tests/list-cover-fallback.html")
  await page.getByRole("button", { name: "Source only" }).click()
  const image = page.locator(".card-thumbnail img")
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-hero.svg")
  await page.setViewportSize({ width: 1200, height: 844 })
  await expect.poll(() => image.evaluate((img) => img.currentSrc)).toContain("valid-horizontal.svg")
})

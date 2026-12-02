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

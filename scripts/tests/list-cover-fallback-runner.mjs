import assert from "node:assert/strict"
import { chromium } from "@playwright/test"

const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 884, height: 1104 } })
  await page.goto("http://127.0.0.1:4177/scripts/tests/list-cover-fallback.html")
  const image = page.locator(".card-thumbnail img")
  await image.waitFor({ state: "visible" })
  await page.waitForFunction(() =>
    globalThis.document
      .querySelector(".card-thumbnail img")
      ?.getAttribute("src")
      ?.endsWith("valid-hero.svg"),
  )
  assert.match(await image.getAttribute("src"), /valid-hero\.svg$/)
  await page.getByRole("button", { name: "Next" }).click()
  await image.waitFor({ state: "detached" })
  assert.equal(await image.count(), 0)
  await page.getByRole("button", { name: "Next" }).click()
  await image.waitFor({ state: "visible" })
  assert.match(await image.getAttribute("src"), /valid-hero\.svg$/)
  globalThis.console.log("PASS: fallback, exhaustion, and next-entry reset")
} finally {
  await browser.close()
}

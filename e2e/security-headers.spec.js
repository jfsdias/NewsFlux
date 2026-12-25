import { expect, test } from "./support/fixtures.js"
import { appSecurityHeaders } from "./support/security-headers.js"

/*
 * SECURITY-HEADERS — every scenario runs under the headers of the live site, and one in which they
 * block something fails (see openApp). Without this one, a server that stopped sending them would
 * make all the others pass for nothing.
 */

test("SECURITY-HEADERS-1: the app under test arrives with the headers of the live site", async ({
  mock,
  openApp,
}) => {
  const { page } = await openApp({ path: null })
  const expected = Object.entries(appSecurityHeaders(mock.url)).map(([name, value]) => [
    name.toLowerCase(),
    value,
  ])

  const document = await page.goto("/all")
  const missing = await page.request.get("/assets/not-there.js")

  expect(missing.status()).toBe(404)
  expect(document.headers()).toMatchObject(Object.fromEntries(expected))
  expect(missing.headers()).toMatchObject(Object.fromEntries(expected))
})

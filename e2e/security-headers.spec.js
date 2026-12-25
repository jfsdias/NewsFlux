import { expect, test } from "./support/fixtures.js"
import { appSecurityHeaders } from "./support/security-headers.js"

// eslint-disable-next-line unicorn/prefer-https -- plain HTTP is what the policy refuses.
const REFUSED = "http://refused.invalid/photo.png"

/*
 * SECURITY-HEADERS — every scenario runs under the headers of the live site, and one in which they
 * block something fails (see openApp). Without these two, a server that stopped sending them, or a
 * watch that stopped seeing, would make all the others pass for nothing.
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

test("SECURITY-HEADERS-2: what the policy refuses is seen by name", async ({ openApp }) => {
  const { blocked, page } = await openApp({ path: "/all" })
  expect(blocked).toEqual([])

  await page.evaluate((address) => {
    new Image().src = address
  }, REFUSED)
  await expect.poll(() => blocked).toEqual([`img-src blocked ${REFUSED}`])
  // Expected here, and so not a failure of this scenario.
  blocked.length = 0
})

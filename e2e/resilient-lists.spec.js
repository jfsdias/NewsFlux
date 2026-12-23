import { expect, test } from "./support/fixtures.js"

const openList = async (openApp, path, outage = false) => {
  const { page } = await openApp({
    path: null,
    settings: { themeMode: "dark", pureBlack: true, markReadBy: "manually" },
  })
  await page.route("**/v1/entries?*", (route) => {
    const params = new URL(route.request().url()).searchParams
    const offset = Number(params.get("offset"))
    const limit = Number(params.get("limit"))
    if (params.get("status") === "unread" && (outage || (offset <= 2 && offset + limit > 2))) {
      return route.abort()
    }
    return route.continue()
  })
  await page.goto(path)
  return page
}

test("RESILIENT-1: Home isolates a failed entry", async ({ openApp }) => {
  const page = await openList(openApp, "/")
  await expect(page.getByText("Some stories couldn't be loaded.")).toBeVisible()
  await expect(page.locator("section.home-highlights, .home-article-section").first()).toBeVisible()
})
test("RESILIENT-2: Catch up isolates a failed entry", async ({ openApp, mock }) => {
  await mock.dataset("morning")
  const page = await openList(openApp, "/morning")
  await expect(page.getByText("Some stories couldn't be loaded.")).toBeVisible()
  await expect(page.locator(".mag-story").first()).toBeVisible()
})
test("RESILIENT-3: Black shows readable network errors on Home and Catch up", async ({
  openApp,
}) => {
  for (const path of ["/", "/morning"]) {
    const page = await openList(openApp, path, true)
    const message = page.getByText(
      "Could not connect to the server. Check your connection and try again.",
    )
    await expect(message).toBeVisible()
    await expect(page.locator("html")).toHaveAttribute("data-pure-black", "")
    const contrast = await message.evaluate((node) => {
      // eslint-disable-next-line unicorn/consistent-function-scoping -- runs inside the page
      const luminance = (color) => {
        const [r, g, b] = color
          .match(/\d+/g)
          .slice(0, 3)
          .map((value) => {
            const channel = Number(value) / 255
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
          })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      let background = node
      while (background && getComputedStyle(background).backgroundColor === "rgba(0, 0, 0, 0)") {
        background = background.parentElement
      }
      return (
        (luminance(getComputedStyle(node).color) + 0.05) /
        (luminance(background ? getComputedStyle(background).backgroundColor : "rgb(0,0,0)") + 0.05)
      )
    })
    expect(contrast).toBeGreaterThanOrEqual(4.5)
  }
})

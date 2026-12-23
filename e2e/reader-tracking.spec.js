import { expect, test } from "./support/fixtures.js"

/*
 * READER-TRACKING — the reader's text gets the letter spacing its font needs: a little for the tight
 * faces, none for the open ones, none for code. Only in a language the reader recognises. Bold text asks
 * for a weight the fonts have (their files are 400 and 700). The text is invented.
 */

const PROSE =
  "<p>The ferry crosses the harbor at night, and the crew of the new boat says that it is the quiet that people notice first.</p>" +
  "<p>It was closed for three months, but the works on the pier are <strong>done</strong> and the timetable is not to change in the spring.</p>" +
  "<ul><li>The pier is open to all of the city, with <code>gate_4</code> for bikes.</li></ul>" +
  "<blockquote><h3>From the captain</h3><p>We waited for this for years.</p></blockquote>"
// Too short to tell its language.
const UNKNOWN = "<p>Harbor, ferry, night.</p>"

const spacing = (locator) =>
  locator.evaluate((node) => {
    const { fontSize, letterSpacing } = getComputedStyle(node)
    // In thousandths of an em; "normal" is none.
    return Math.round((Number.parseFloat(letterSpacing) / Number.parseFloat(fontSize)) * 1000) || 0
  })

test("READER-TRACKING-1-420: each font brings its own letter spacing", async ({
  openApp,
  mock,
}) => {
  const { entries } = await mock.json("/v1/entries?limit=1")
  const [{ id }] = entries

  for (const [fontFamily, content, expected] of [
    ["serif", PROSE, 12],
    ["system-ui", PROSE, 6],
    ["'Noto Sans', 'Noto Sans SC', sans-serif", PROSE, 0],
    ["serif", UNKNOWN, 0],
  ]) {
    const { page, errors } = await openApp({
      path: null,
      width: 420,
      height: 912,
      touch: true,
      settings: { fontFamily, themeMode: "dark", markReadBy: "manually" },
    })
    await page.route(/\/v1\/(.*\/)?entries(\/\d+)?(\?.*)?$/u, async (route) => {
      if (route.request().method() !== "GET") {
        return route.fallback()
      }
      const response = await route.fetch()
      const body = await response.json()
      await route.fulfill({
        response,
        json: body.entries
          ? { ...body, entries: body.entries.map((entry) => ({ ...entry, content })) }
          : { ...body, content },
      })
    })
    await page.goto(`/all/entry/${id}`)
    const paragraph = page.locator(".article-body p").first()
    await expect(paragraph).toBeVisible()
    expect(await spacing(paragraph)).toBe(expected)
    if (content === PROSE) {
      expect(await spacing(page.locator(".article-body li"))).toBe(expected)
      expect(await spacing(page.locator(".article-body blockquote p"))).toBe(expected)
      expect(await spacing(page.locator(".article-body blockquote h3"))).toBe(0)
      expect(await spacing(page.locator(".article-body code"))).toBe(0)
      await expect(page.locator(".article-body strong")).toHaveCSS("font-weight", "600")
    }
    expect(errors).toEqual([])
    await page.close()
  }
})

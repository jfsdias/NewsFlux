import { expect, test } from "./support/fixtures.js"

// The classic reader (Settings › Appearance › Immersive reader off): this spec covers its bars;
// the immersive rail is covered by e2e/immersive-reader.spec.js.

for (const width of [466, 884]) {
  test(`NF-READING-3-${width}: reversible presentation`, async ({ openApp, mock }) => {
    const { page, context, errors } = await openApp({
      path: null,
      width,
      height: 1104,
      touch: true,
      settings: { markReadBy: "manually", immersiveReader: false },
    })
    const entry = await mock.json("/v1/entries/1")
    const body = [
      '<section id="presentation-prose">',
      "<h2>Editorial heading</h2>",
      "<p>Visible lead with <strong>inline emphasis</strong>.</p>",
      "<ul><li>First item</li><li>Second item</li></ul>",
      "<blockquote>Visible quotation.</blockquote>",
      "<p hidden>Synthetic visibility marker.</p>",
      "</section>",
      "<table><tbody><tr><td>Table value</td></tr></tbody></table>",
    ].join("")
    await context.route(`${mock.url}/v1/entries/1`, (route) =>
      route.fulfill({ json: { ...entry, content: body } }),
    )
    await page.goto("/all/entry/1")
    // Compact windows keep "Aa" as the first row of the More sheet.
    const openSheet = async () => {
      if (width === 466) {
        await page.getByRole("button", { name: "More actions", exact: true }).click()
        await page
          .getByRole("dialog", { name: "More", exact: true })
          .getByRole("button", { name: "Text and reading options" })
          .click()
      } else {
        await page.getByRole("button", { name: "Text and reading options" }).click()
      }
    }
    const toggle = page.getByRole("switch", { name: "Optimized reading" })
    const article = page.locator(".article-body")
    // Feed markup prefixes ids (`feed-anchor-`) to prevent DOM clobbering, and drops data-* attributes.
    const prose = page.locator("#feed-anchor-presentation-prose")
    const marker = prose.locator("[hidden]")
    const lead = prose.locator("p").first()
    await expect(prose).toBeVisible()
    await openSheet()
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    await expect(marker).toBeHidden()
    const markup = await prose.innerHTML()
    // Optimized reading adds paragraph spacing and leading; at wide tiers the base leading already
    // equals the optimized 1.7, so compare the vertical space one paragraph takes.
    const lineHeight = () =>
      lead.evaluate((element) => {
        const style = getComputedStyle(element)
        return (
          Number.parseFloat(style.lineHeight) +
          Number.parseFloat(style.marginTop) +
          Number.parseFloat(style.marginBottom)
        )
      })
    const originalLeading = await lineHeight()

    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    await expect(article).toHaveAttribute("data-optimized-reading", "true")
    await expect.poll(lineHeight).toBeGreaterThan(originalLeading)
    expect(await prose.innerHTML()).toBe(markup)
    await expect(marker).toBeHidden()
    await expect(article.getByText("Table value")).toBeVisible()
    expect(await article.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)

    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    await expect(article).not.toHaveAttribute("data-optimized-reading", "true")
    await expect.poll(lineHeight).toBe(originalLeading)
    expect(await prose.innerHTML()).toBe(markup)
    await expect(marker).toBeHidden()

    await toggle.click()
    await page.goto("/all/entry/2")
    await openSheet()
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    expect(await mock.mutations()).toEqual([])
    expect(errors).toEqual([])
  })
}

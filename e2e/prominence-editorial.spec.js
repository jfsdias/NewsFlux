import { expect, test } from "./support/fixtures.js"

const DAY_MS = 24 * 60 * 60 * 1000

for (const language of ["en-US", "pt-BR"]) {
  for (const [width, height] of [
    [430, 932],
    [951, 669],
    [884, 1104],
    [1280, 800],
  ]) {
    test(`PROMINENCE-${width}-${language}: sealed editorial block and reasons`, async ({
      openApp,
    }) => {
      const { page, errors } = await openApp({
        path: null,
        width,
        height,
        touch: width < 1000,
        userAgent:
          width === 951
            ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"
            : undefined,
        // Exercise migration from the old default, overriding the fixture's explicit choice.
        settings: {
          language,
          articleListLayout: "column",
          articleListLayoutChosen: false,
          markReadOnScroll: false,
          showStatus: "all",
          enableContextMenu: true,
        },
      })
      let offered = []
      await page.route("**/v1/feeds/1/entries?*", async (route) => {
        const response = await route.fetch()
        const data = await response.json()
        // Only the lead is new for its source; the other seven are days older, so the reason the
        // dialog names can only be the lead's.
        const now = Date.now()
        const entries = Array.from({ length: 8 }, (_, i) => ({
          ...data.entries[0],
          id: 8000 + i,
          title: `Solar energy research results ${i}`,
          url: `https://example.org/story/${i}`,
          published_at: new Date(now - i * 3 * DAY_MS).toISOString(),
          status: "unread",
          content: "<p>Research results from the solar observatory.</p>",
          enclosures: [],
        }))
        offered = entries.map(({ published_at }) => published_at)
        await route.fulfill({ response, json: { entries, total: entries.length } })
      })
      if (width === 951) {
        const cdp = await page.context().newCDPSession(page)
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 2,
          mobile: true,
          displayFeature: { orientation: "vertical", offset: 467, maskLength: 16 },
        })
      }
      await page.goto("/feed/1")
      const lead = page.locator('[data-editorial-module="lead"]')
      await expect(lead).toHaveCount(1)
      await expect(lead.locator(".grid-card-media")).toHaveCount(0)
      if (width === 951) {
        await expect
          .poll(() =>
            page.locator(".feedmag-cell, .editorial-section").evaluateAll(
              (nodes) =>
                nodes.filter((n) => {
                  const r = n.getBoundingClientRect()
                  return r.left < 483 && r.right > 467
                }).length,
            ),
          )
          .toBe(0)
      }
      await expect(
        page
          .locator("h1, nav [class*='title']")
          .evaluateAll((nodes) =>
            nodes
              .filter(
                (n) =>
                  n.getClientRects().length > 0 && getComputedStyle(n).textOverflow === "ellipsis",
              )
              .map((n) => [n.tagName, n.className, n.textContent]),
          ),
      ).resolves.toEqual([])
      // The lead is the one story that is new for its source: the others are older.
      expect(offered).toHaveLength(8)
      expect(new Set(offered).size).toBe(8)
      expect(offered.slice(1).every((date) => date < offered[0])).toBe(true)
      await lead.locator(".card-quick-actions").click()
      const why = language === "pt-BR" ? "Por que em destaque?" : "Why is this large?"
      await page.getByText(why, { exact: true }).click()
      await expect(
        page
          .getByRole("dialog")
          .getByText(
            language === "pt-BR" ? "Recente para o ritmo desta fonte" : "New for this source",
          ),
      ).toBeVisible()
      expect(errors).toEqual([])
    })
  }
}

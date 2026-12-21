import { expect, test } from "./support/fixtures.js"

const parseRgb = (value) =>
  value
    .match(/\d+(\.\d+)?/g)
    .slice(0, 3)
    .map(Number)
const linearChannel = (value) => {
  const v = value / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const luminance = ([r, g, b]) =>
  0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b)
const contrastRatio = (first, second) => {
  const [high, low] = [luminance(parseRgb(first)), luminance(parseRgb(second))].toSorted(
    (x, y) => y - x,
  )
  return (high + 0.05) / (low + 0.05)
}

const openStory = async (openApp, readerTheme, width, language, immersiveReader = true) => {
  const { page } = await openApp({
    path: null,
    width,
    height: width === 951 ? 669 : 932,
    touch: true,
    settings: {
      readerTheme,
      language,
      immersiveReader,
      languageChosen: true,
      themeMode: "dark",
      markReadBy: "manually",
      showStatus: "all",
    },
  })
  if (width === 951) {
    await page.addInitScript(() =>
      Object.defineProperty(globalThis, "viewport", {
        value: { segments: [new DOMRect(0, 0, 467, 669), new DOMRect(484, 0, 467, 669)] },
      }),
    )
  }
  await page.goto("/all/entry/601")
  await expect(page.locator(".article-title")).toBeVisible()
  return page
}

for (const [theme, width, locale] of [
  ["dark", 430, "en-US"],
  ["black", 430, "pt-BR"],
  ["dark", 951, "pt-BR"],
  ["black", 951, "en-US"],
  ["sepia", 430, "en-US"],
  ["warm-night", 430, "en-US"],
  ["light", 430, "en-US"],
]) {
  test(`IMMERSIVE-11-${theme}-${width}: neutral body and tinted ends`, async ({
    openApp,
    mock,
  }) => {
    await mock.dataset("immersive")
    for (const language of ["dark", "black"].includes(theme)
      ? [locale, locale === "en-US" ? "pt-BR" : "en-US"]
      : [locale]) {
      const page = await openStory(openApp, theme, width, language)
      if (width === 951) {
        const crossing = await page
          .locator(".article-title, .article-body p, .reader-rail button")
          .evaluateAll((nodes) =>
            nodes.flatMap((node) => {
              const range = document.createRange()
              range.selectNodeContents(node)
              return [...range.getClientRects()]
                .filter((r) => r.left < 483 && r.right > 467 && r.top < 669 && r.bottom > 0)
                .map((r) => [node.className, r.left, r.right])
            }),
          )
        expect(crossing).toEqual([])
      }
      await expect(page.locator(".article-content")).toHaveAttribute("data-tint-source", "image")
      await expect(page.locator(".imm-hero__fade")).toHaveCSS("background-image", /linear-gradient/)
      const colors = await page.evaluate(() => {
        const root = document
        const css = (selector) => getComputedStyle(root.querySelector(selector))
        const region = (selector, ...roles) => [
          css(selector).backgroundColor,
          ...roles.map((role) => css(role).color),
        ]
        return {
          surface: css(".article-container").getPropertyValue("--nf-surface-content").trim(),
          body: region(".imm-stage", ".article-body p", ".article-body a"),
          hero: region(".imm-hero", ".article-title", ".imm-hero .article-date"),
          footer: region(
            ".imm-footer",
            ".article-end__done",
            ".article-end__from",
            ".article-end__original",
          ),
          tint: css(".article-content").getPropertyValue("--imm-bg").trim(),
        }
      })
      await expect(page.locator(".imm-stage")).toHaveCSS(
        "background-color",
        theme === "black"
          ? "rgb(0, 0, 0)"
          : await page.evaluate((value) => {
              const el = document.createElement("div")
              el.style.color = value
              return el.style.color
            }, colors.surface),
      )
      expect(colors.hero[0]).toBe(colors.footer[0])
      expect(colors.hero[0]).not.toBe(colors.body[0])
      expect(colors.hero[0]).toBe(
        await page.evaluate((value) => {
          const el = document.createElement("div")
          el.style.color = value
          return el.style.color
        }, colors.tint),
      )
      for (const name of ["body", "hero", "footer"]) {
        const [bg, ...inks] = colors[name]
        const ratios = inks.map((ink) => contrastRatio(ink, bg))
        console.log(theme, name, ratios.map((x) => x.toFixed(2)).join("/"))
        expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5)
      }
      await expect(page.locator(".article-body a").first()).toHaveCSS(
        "text-decoration-line",
        "underline",
      )
      const done = language === "pt-BR" ? "Concluir" : "Done"
      await expect(page.locator(".imm-footer")).toContainText(done)
      const next = page.getByTestId("article-end-next")
      await expect(next).toContainText(language === "pt-BR" ? "Próxima" : "Next")
      await expect(next).toContainText("A fern survey")
      await next.click()
      await expect(page).toHaveURL(/entry\/602$/)
      await page.goto("/all/entry/605")
      await expect(page.locator(".imm-footer")).toContainText(done)
      await expect(next).toHaveCount(0)
      await page.locator(".article-end__done").click()
      await expect(page).not.toHaveURL(/entry\/605$/)
    }
  })
}

test("IMMERSIVE-12: Aa in both readers, chrome travel and image brightness", async ({
  openApp,
  mock,
}) => {
  await mock.dataset("immersive")
  for (const immersive of [true, false]) {
    const page = await openStory(openApp, "dark", 430, "en-US", immersive)
    const bar = page.getByTestId(immersive ? "reader-rail" : "reader-action-bar")
    const text = bar.getByRole("button", { name: "Text", exact: true })
    await expect(text).toBeVisible({ timeout: 3000 })
    await text.click()
    await expect(page.getByRole("dialog", { name: /^Text/ })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await bar.getByRole("button", { name: "More actions" }).click()
    await expect(page.getByRole("dialog", { name: "More", exact: true })).toBeVisible()
    await expect(page.getByRole("dialog").locator('[data-action="text"]')).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    const photo = page.locator(immersive ? ".imm-hero__image" : ".article-body img").first()
    await expect(photo).toHaveCSS("filter", "brightness(0.92)")
    if (immersive) {
      await page.locator(".article-title").click()
      const scroller = page
        .locator(
          ".article-container .adaptive-scroll-area-native, .article-container .simplebar-content-wrapper",
        )
        .first()
      await scroller.evaluate((el) => (el.scrollTop = 40))
      await expect(bar).toHaveClass(/reader-rail--hidden/)
      await scroller.evaluate((el) => (el.scrollTop = 20))
      await expect(bar).not.toHaveClass(/reader-rail--hidden/)
      await scroller.evaluate((el) => (el.scrollTop = el.scrollHeight))
      await expect(bar).toHaveClass(/reader-rail--hidden/)
    } else {
      await page.locator(".article-body .image-overlay-button").first().click()
      await expect(page.locator(".article-lightbox .yarl__slide_image").first()).toHaveCSS(
        "filter",
        "none",
      )
    }
  }
})

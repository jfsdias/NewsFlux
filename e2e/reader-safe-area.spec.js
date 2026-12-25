import { cards } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * READER-STRIP — the iPhone Duo keeps a strip on the right for its clock (84px, folded and open).
 * The story paints under it, like the rest of the screen; its text and controls stay out of it, and
 * unfolding keeps both the place and the controls. The sheets the story opens keep theirs out too.
 */

const STRIP = 84
const CLOSED = { width: 466, height: 678 }
const OPEN = { width: 669, height: 951 }

const openStory = async (openApp, viewport, from = "/feed/1") => {
  const { page, context } = await openApp({
    path: null,
    ...viewport,
    touch: true,
    settings: { showStatus: "all", markReadBy: "manually" },
  })
  const cdp = await context.newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: 0, right: STRIP, bottom: 0, left: 0 },
  })
  await page.goto(from)
  await (from === "/" ? page.getByRole("link", { name: /^Notícia/ }) : cards(page)).first().click()
  await expect(page.getByTestId("reader-rail")).toBeVisible()
  return page
}

const edges = (page) =>
  page.evaluate(() => {
    const right = (selector) =>
      Math.max(
        ...[...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect().right),
      )
    return {
      hero: right(".imm-hero"),
      controls: right(".reader-rail button"),
      text: right(".imm-hero__copy h1, .imm-hero__copy h2, .article-body p"),
      column: right(".article-body p"),
      rail: Math.min(
        ...[...document.querySelectorAll(".reader-rail button")].map(
          (el) => el.getBoundingClientRect().left,
        ),
      ),
    }
  })

// The right edge of what can be read or tapped in the sheet on top.
const sheetEdge = (page) =>
  page.evaluate(() =>
    Math.max(
      ...[...document.querySelectorAll(".arco-modal")]
        .at(-1)
        .querySelectorAll("button, h2, p, input")
        .values()
        .map((el) => el.getBoundingClientRect())
        .filter((box) => box.width > 0)
        .map((box) => box.right),
    ),
  )

for (const [id, viewport] of [
  ["closed", CLOSED],
  ["open", OPEN],
]) {
  test(`READER-STRIP-${id}: the story paints under the clock, text and controls stay out`, async ({
    openApp,
  }) => {
    const page = await openStory(openApp, viewport)
    const box = await edges(page)
    await page.screenshot({ path: `/tmp/strip/${id}.png` })
    const free = viewport.width - STRIP
    expect(box.hero).toBeCloseTo(viewport.width, 0)
    // Painted there too, not cut by the page's frame.
    expect(
      await page.evaluate(
        ([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest(".imm-hero")),
        [viewport.width - 8, 40],
      ),
    ).toBe(true)
    expect(box.text).toBeLessThanOrEqual(free)
    expect(box.controls).toBeLessThanOrEqual(free)
    // The controls sit at the edge of the free area, not a second strip away from it.
    expect(box.controls).toBeGreaterThan(free - 24)
    if (id === "open") {
      expect(box.column).toBeLessThanOrEqual(box.rail)
    }
    for (const name of ["Text", "More actions"]) {
      await page.getByTestId("reader-rail").getByRole("button", { name, exact: true }).click()
      const close = page.locator(".arco-modal .accessible-modal-close-button")
      await expect(close).toBeInViewport({ ratio: 1 })
      expect(await sheetEdge(page)).toBeLessThanOrEqual(free)
      await close.click()
      await expect(close).toHaveCount(0)
    }
  })
}

test("READER-STRIP-unfold: a story just opened keeps its headline and its controls", async ({
  openApp,
}) => {
  const page = await openStory(openApp, CLOSED)
  await page.setViewportSize(OPEN)
  await expect(page.getByTestId("reader-rail")).not.toHaveClass(/reader-rail--hidden/)
  await page.waitForTimeout(400)
  await expect(page.getByTestId("reader-rail")).not.toHaveClass(/reader-rail--hidden/)
  const top = await page
    .locator(".article-container .adaptive-scroll-area-native")
    .first()
    .evaluate((el) => el.scrollTop)
  expect(top).toBe(0)
})

for (const [id, viewport] of [
  ["closed", CLOSED],
  ["open", OPEN],
  ["open-wide", { width: 951, height: 669 }],
]) {
  test(`READER-STRIP-home-${id}: a story opened from Home keeps its controls on the screen`, async ({
    openApp,
  }) => {
    const page = await openStory(openApp, viewport, "/")
    for (const button of await page.getByTestId("reader-rail").getByRole("button").all()) {
      const box = await button.boundingBox()
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - STRIP)
    }
  })
}

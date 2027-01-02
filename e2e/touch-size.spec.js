import { expect, test } from "./support/fixtures.js"

/*
 * TOUCH-SIZE — on a touch screen every control answers in at least 44 x 44 px (DESIGN.md), however
 * small it is drawn. What sits in a line of text (display: inline) follows the text. The shortcuts
 * are left out: they are for a keyboard.
 */

const CONTROLS = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "select",
  "summary",
  "textarea",
  "[role=button]",
  "[role=radio]",
  "[role=switch]",
  "[role=tab]",
].join(",")

// Controls that were too small once: a page that shows none of its own would pass unseen.
const KNOWN = {
  "/discover": ["Brazil", "World"],
  "Settings, story": ["Show again"],
  "Settings, lists": ["Choose folders"],
  "Settings, reading": ["Show the tour again"],
}

/* eslint-disable unicorn/consistent-function-scoping -- the whole function runs inside the page. */
// The controls inside `scope` and the ones that answer in less than 44 px, by what the page says is
// under the finger: a control larger than its drawing (a pseudo-element, a label) counts whole.
const measureControls = (page, scope) =>
  page
    .locator(scope)
    .last()
    .evaluate((root, controls) => {
      const names = []
      const small = []
      for (const control of root.querySelectorAll(controls)) {
        const isInText =
          control.matches("a, button") && getComputedStyle(control).display === "inline"
        if (
          isInText ||
          control.disabled ||
          control.closest("[inert], [aria-hidden=true]") ||
          !control.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        ) {
          continue
        }
        control.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
        const box = control.getBoundingClientRect()
        const field = control.closest(".arco-input-inner-wrapper, .arco-select-view, label")
        const parts = [control, ...(control.labels ?? []), ...(field ? [field] : [])]
        const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
        const answers = (x, y) => {
          const under = document.elementFromPoint(middle.x + x, middle.y + y)
          return under !== null && parts.some((part) => part.contains(under))
        }
        const reach = (x, y) => {
          let steps = 0
          while (steps < 44 && answers(x * (steps + 1), y * (steps + 1))) {
            steps += 1
          }
          return steps
        }
        if (box.width === 0 || !answers(0, 0)) {
          continue
        }
        const width = reach(-1, 0) + reach(1, 0) + 1
        const height = reach(0, -1) + reach(0, 1) + 1
        const name = control.getAttribute("aria-label") ?? control.textContent.trim()
        names.push(name)
        // Half a pixel is lost on each side when an edge falls between two pixels.
        if (width < 43 || height < 43) {
          small.push(`${control.className || control.tagName} "${name}" ${width}x${height}`)
        }
      }
      return { names, small }
    }, CONTROLS)
/* eslint-enable unicorn/consistent-function-scoping */

for (const { width, height } of [
  { width: 420, height: 912 },
  { width: 951, height: 669 },
]) {
  test(`TOUCH-SIZE-1-${width}: every control answers in 44px`, async ({ openApp }) => {
    const { page } = await openApp({ path: null, width, height, touch: true })
    const check = async (place, scope) => {
      // A panel that is still opening is drawn smaller than it is.
      await page.evaluate(() =>
        Promise.allSettled(
          document
            .getAnimations()
            .filter(
              ({ effect, playState, timeline }) =>
                timeline === document.timeline &&
                playState === "running" &&
                effect.getComputedTiming().endTime !== Infinity,
            )
            .map(({ finished }) => finished),
        ),
      )
      const { names, small } = await measureControls(page, scope)
      expect.soft(small, place).toEqual([])
      expect.soft(names, place).toEqual(expect.arrayContaining(KNOWN[place] ?? []))
      expect.soft(names.length, place).toBeGreaterThan(3)
    }

    await test.step("lists and pages", async () => {
      for (const path of ["/", "/all", "/sources", "/discover", "/all/entry/1"]) {
        await page.goto(path)
        await expect(page.locator("main :is(h1, h2, h3):visible").first()).toBeVisible()
        await page.waitForLoadState("networkidle")
        await check(path, "body")
      }
    })

    await test.step("Home tools", async () => {
      await page.goto("/")
      await page.getByRole("button", { name: "Home tools" }).click()
      await expect(page.getByRole("dialog", { name: "Home tools" })).toBeVisible()
      await check("Home tools", "[role=dialog]")
    })

    await test.step("Settings", async () => {
      await page.goto("/settings")
      const tabs = page.locator("[data-settings-tab-key]")
      await expect(tabs.first()).toBeVisible()
      const keys = await tabs.evaluateAll((all) => all.map((tab) => tab.dataset.settingsTabKey))
      for (const key of new Set(keys).difference(new Set(["hotkeys"]))) {
        await page.goto("/settings")
        await page.locator(`[data-settings-tab-key="${key}"]`).first().click()
        await expect(page.locator(`[data-settings-panel-key="${key}"]`)).toBeVisible()
        await check(`Settings, ${key}`, "[role=dialog]")
      }
    })
  })
}

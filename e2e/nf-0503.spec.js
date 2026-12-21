import { expect, test } from "./support/fixtures.js"

test.use({ essentials: true })

// Duo closed, as in duo-closed-nav.spec.js.
const home = async (openApp) => {
  const { page } = await openApp({
    path: "/",
    width: 466,
    height: 678,
    touch: true,
    settings: {
      themeMode: "dark",
      markReadBy: "manually",
      compactNavDestinations: ["home", "all", "today", "starred"],
    },
  })
  const tools = page.getByRole("button", { name: "Home tools" })
  const toggle = page.getByRole("switch", { name: "Balance sources" })
  const close = page.getByRole("button", { name: "Close", exact: true })
  await expect(tools).toBeVisible()
  return { page, tools, toggle, close }
}

test("NF-0503-BALANCE: opt in by touch on dark Duo closed", async ({ openApp }) => {
  const { page, tools, toggle, close } = await home(openApp)
  await tools.tap()
  await expect(toggle).not.toBeChecked()
  await expect(page.getByText("Give less frequent sources a chance to appear.")).toBeVisible()
  await toggle.tap()
  await expect(toggle).toBeChecked()
  await close.tap()
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("settings")).homeQuietSourceDiversity,
    ),
  ).toBe(true)
  await tools.tap()
  await expect(toggle).toBeChecked()
})

test("NF-0503-EXPLAIN-UNDO: disclose a reason and undo a change", async ({ openApp }) => {
  const { page, tools, toggle, close } = await home(openApp)
  await tools.tap()
  await toggle.tap()
  await page.getByRole("button", { name: "Undo", exact: true }).tap()
  await expect(toggle).not.toBeChecked()
  await toggle.tap()
  await close.tap()
  const reason = page.locator(".home-balance-reason").first()
  await expect(reason.locator("p")).toBeHidden()
  await reason.locator("summary").tap()
  await expect(reason.locator("p")).toHaveText(
    /One eligible story from this source|More sources represented/,
  )
})

test("NF-0503-CHRONOLOGY-NO-WRITES: All retains order without mutations", async ({ openApp }) => {
  const { page, tools, toggle, close } = await home(openApp)
  const writes = []
  await page.route("**/v1/**", (route) => {
    const method = route.request().method()
    if (["GET", "HEAD", "OPTIONS"].includes(method)) {
      return route.continue()
    }
    writes.push(method)
    return route.abort()
  })
  const all = async () => {
    await page.getByTestId("compact-nav-all").tap()
    const rows = page.locator("a.article-entry[data-entry-id]")
    await expect(page).toHaveURL(/\/all$/)
    await expect(rows.nth(4)).toBeVisible()
    // The URL changes before the new view mounts, so the first visible rows can still be
    // the previous view's list (or a mid-swap empty list). Capture only once the first
    // five ids are stable across consecutive reads.
    const firstFive = () =>
      rows.evaluateAll((nodes) => nodes.slice(0, 5).map((node) => node.dataset.entryId))
    let previous = await firstFive()
    let stableReads = 0
    await expect
      .poll(
        async () => {
          const current = await firstFive()
          stableReads =
            current.length === 5 && current.join(",") === previous.join(",") ? stableReads + 1 : 0
          previous = current
          return stableReads
        },
        { polling: 250, timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(2)
    return previous
  }
  const before = await all()
  await page.getByTestId("compact-nav-home").tap()
  await tools.tap()
  await toggle.tap()
  await close.tap()
  expect(await all()).toEqual(before)
  expect(writes).toEqual([])
})

test("NF-0503-DUO-OPEN-FOLD: Home tools and balance reasons clear the hinge", async ({
  openApp,
}) => {
  const { page } = await openApp({ path: null, width: 951, height: 669, touch: true })
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, "viewport", {
      configurable: true,
      value: {
        segments: [new DOMRect(0, 0, 460, innerHeight), new DOMRect(491, 0, 460, innerHeight)],
      },
    })
  })
  await page.goto("/")
  await expect(page.locator(".app")).toHaveAttribute("data-book-fold", "segments")
  const clearOfFold = async (container) => {
    const controls = container.locator(
      ":is(button, a[href], input, select, textarea, summary, [role=switch], [role=button], [tabindex]):visible",
    )
    await expect(controls.first()).toBeVisible()
    await expect
      .poll(() =>
        controls.evaluateAll((nodes) =>
          nodes
            .filter((node) => {
              const { left, right } = node.getBoundingClientRect()
              return left < 495 && right > 455
            })
            .map((node) => node.outerHTML),
        ),
      )
      .toEqual([])
  }
  await page.getByRole("button", { name: "Home tools" }).tap()
  const sheet = page.getByRole("dialog", { name: "Home tools" })
  const toggle = sheet.getByRole("switch", { name: "Balance sources" })
  await expect(toggle).toBeVisible()
  await clearOfFold(sheet)
  await toggle.tap()
  await expect(sheet.getByRole("button", { name: "Undo", exact: true })).toBeVisible()
  await clearOfFold(sheet)
  await sheet.getByRole("button", { name: "Close", exact: true }).tap()
  await expect(sheet).toBeHidden()
  await clearOfFold(page.locator(".home-balance-reason"))
})

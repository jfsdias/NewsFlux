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
  // Guard the Miniflux API by URL path (/v1/* on the mock server). A build with
  // VITE_STORY_CANDIDATE_RANKING=1 also POSTs /api/story-candidates/v1/rank, a ranking read whose
  // path merely contains /v1/; it is not a Miniflux write, so it is left alone here.
  await page.route(
    (url) => new URL(url).pathname.startsWith("/v1/"),
    (route) => {
      const method = route.request().method()
      if (["GET", "HEAD", "OPTIONS"].includes(method)) {
        return route.continue()
      }
      writes.push(method)
      return route.abort()
    },
  )
  const all = async () => {
    await page.getByTestId("compact-nav-all").tap()
    const rows = page.locator("a.article-entry[data-entry-id]")
    await expect(page).toHaveURL(/\/all$/)
    // Deterministic /all-mounted signal: the nav marks All as the current page (aria-current,
    // set once the full bar is restored on navigation) AND the first row belongs to the /all
    // fixture list (id 1 is the newest entry, which /all leads with). Right after the URL
    // changes, the fading-out previous view's rows can still be in the DOM, so neither the
    // URL nor the first visible row alone is enough.
    await expect(page.getByTestId("compact-nav-all")).toHaveAttribute("aria-current", "page")
    await expect(rows.first()).toHaveAttribute("data-entry-id", "1")
    await expect(rows.nth(4)).toBeVisible()
    return rows.evaluateAll((nodes) => nodes.slice(0, 5).map((node) => node.dataset.entryId))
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

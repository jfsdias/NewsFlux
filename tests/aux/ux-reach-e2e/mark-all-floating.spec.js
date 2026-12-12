import { expect, test } from "#e2e/support/fixtures.js"

const ACTION_NAME = "Mark all as read"
const getAction = (page) => page.getByRole("button", { name: ACTION_NAME })
// Moving the control is a long press (>= 450 ms) on the control itself; there is no grip.
const HOLD_MS = 600
const centreOf = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
const holdAndDragWithMouse = async (page, from, delta, options = {}) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.waitForTimeout(HOLD_MS)
  await page.mouse.move(from.x + delta.x, from.y + delta.y, { steps: 6, ...options })
  await page.mouse.up()
}
// A hold that never drags: the release shows the position popover.
const holdAndRelease = async (page, from) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.waitForTimeout(HOLD_MS)
  await page.mouse.up()
}
const holdAndDragWithTouch = async (client, page, from, delta) => {
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: from.x, y: from.y }],
  })
  await page.waitForTimeout(HOLD_MS)
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ id: 1, x: from.x + delta.x, y: from.y + delta.y }],
  })
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
}
const getMutationRequests = async (mock) => {
  const requests = await mock.requests()
  return requests.filter((request) => request.startsWith("PUT /v1/entries"))
}

// Phones (COMPACT window class) dock the single tonal pill above the tab bar at the right edge, so
// it is fixed rather than in the footer flow, and a drag can only move it away from that edge.
const isCompactViewport = (width, height) => width < 600 && height >= 480

const COARSE_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 449, height: 682 },
  { width: 466, height: 844 },
  { width: 597, height: 880 },
  { width: 704, height: 869 },
  { width: 768, height: 1024 },
  { width: 769, height: 1024 },
  { width: 884, height: 1104 },
  { width: 884, height: 1107 },
  { width: 939, height: 1271 },
  { width: 992, height: 1200 },
  { width: 993, height: 1200 },
  { width: 1024, height: 768 },
  { width: 1114, height: 720 },
  { width: 1119, height: 611 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
]

test("UX-REACH-01: coarse-pointer control stays reachable without blocking article hits or navigation", async ({
  openApp,
  mock,
}) => {
  for (const { width, height } of COARSE_VIEWPORTS) {
    // The original failure happened at 993px while the entries request was still pending.
    const delayedEntriesViewport = width === 993
    if (delayedEntriesViewport) {
      await mock.fault("entries", "slow")
    }

    const { page } = await openApp({
      path: delayedEntriesViewport ? null : "/all",
      width,
      height,
      touch: true,
    })
    const delayedEntriesResponse = delayedEntriesViewport
      ? page.waitForResponse((response) => {
          const url = new URL(response.url())
          return (
            response.request().method() === "GET" &&
            url.pathname === "/v1/entries" &&
            url.searchParams.get("limit") === "100"
          )
        })
      : null
    if (delayedEntriesViewport) {
      await page.goto("/all")
    }

    const action = getAction(page)
    await expect(action).toBeVisible()
    await expect(page.locator('button[aria-label="Mark all as read"]')).toHaveCount(1)

    const pointerState = await page.evaluate(() => ({
      innerWidth: globalThis.innerWidth,
      innerHeight: globalThis.innerHeight,
      visualViewportWidth: globalThis.visualViewport?.width,
      visualViewportHeight: globalThis.visualViewport?.height,
      anyPointerCoarse: globalThis.matchMedia("(any-pointer: coarse)").matches,
      floatingMode: document
        .querySelector(".mark-all-read-floating")
        ?.classList.contains("mark-all-read-floating--active"),
    }))
    expect(pointerState.innerWidth).toBe(width)
    expect(pointerState.visualViewportWidth).toBe(width)
    expect(pointerState.anyPointerCoarse).toBe(true)
    expect(pointerState.floatingMode, `unused preference stays docked at ${width}x${height}`).toBe(
      false,
    )

    await expect(page.locator(".mark-all-read-drag-handle")).toHaveCount(0)

    if (delayedEntriesViewport) {
      await expect(page.locator(".article-entry")).toHaveCount(0)
      await mock.fault("entries", "ok")
      await delayedEntriesResponse
    }
    await expect(page.locator(".article-entry").first()).toBeVisible()

    const floating = page.locator(".mark-all-read-floating")
    await expect(floating).toHaveCSS(
      "position",
      isCompactViewport(width, height) ? "fixed" : "relative",
    )
    const bounds = await floating.boundingBox()
    const navBounds = await page
      .locator(".compact-nav-bar, .medium-navigation-rail, .desktop-sidebar-slot .sidebar")
      .evaluateAll((elements) =>
        elements.map((element) => {
          const { bottom, left, right, top } = element.getBoundingClientRect()
          return { bottom, left, right, top, width: element.getBoundingClientRect().width }
        }),
      )

    expect(bounds).not.toBeNull()
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.y).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(height)
    expect(bounds.width).toBeGreaterThanOrEqual(48)
    expect(bounds.height).toBeGreaterThanOrEqual(48)

    const articleHitRemainsAvailable = await page.evaluate((floatingBounds) => {
      const articles = [...document.querySelectorAll(".article-entry")]
      const target = articles.find((article) => {
        const rect = article.getBoundingClientRect()
        const x = rect.left + rect.width / 2
        const y = rect.top + rect.height / 2
        const overlapsFloating =
          x >= floatingBounds.x &&
          x <= floatingBounds.x + floatingBounds.width &&
          y >= floatingBounds.y &&
          y <= floatingBounds.y + floatingBounds.height
        return rect.width > 0 && rect.height > 0 && !overlapsFloating
      })
      if (!target) {
        return false
      }

      const rect = target.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return Boolean(hit?.closest(".article-entry"))
    }, bounds)
    expect(articleHitRemainsAvailable).toBe(true)

    for (const nav of navBounds.filter(({ width }) => width > 0)) {
      const intersectsNavigation =
        bounds.x < nav.right &&
        bounds.x + bounds.width > nav.left &&
        bounds.y < nav.bottom &&
        bounds.y + bounds.height > nav.top
      expect(intersectsNavigation, `navigation overlap at ${width}x${height}`).toBe(false)
    }

    await page.locator(".entry-list").evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    await expect(action).toBeVisible()
  }

  const { page: wideTouchPage } = await openApp({
    path: "/all",
    width: 1280,
    height: 800,
    touch: true,
  })
  const wideTouchControl = wideTouchPage.locator(".mark-all-read-floating")
  const wideTouchBefore = await wideTouchControl.boundingBox()
  const wideTouchAction = await getAction(wideTouchPage).boundingBox()
  const wideTouchClient = await wideTouchPage.context().newCDPSession(wideTouchPage)
  // Rail windows dock the control on the trailing edge, so the free direction is toward the list.
  await holdAndDragWithTouch(wideTouchClient, wideTouchPage, centreOf(wideTouchAction), {
    x: -64,
    y: 24,
  })
  const wideTouchAfter = await wideTouchControl.boundingBox()
  expect(wideTouchAfter.x).toBeLessThan(wideTouchBefore.x - 32)
  expect(await getMutationRequests(mock)).toHaveLength(0)
  await expect(wideTouchPage.getByText("Mark all as read?", { exact: true })).toBeHidden()
  await wideTouchClient.detach()
})

test("UX-REACH-01: dragging moves the control but emits no bulk mutation or confirmation", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/all",
    width: 466,
    height: 844,
    touch: true,
    settings: { skipMarkAllReadConfirmation: false },
  })
  const action = getAction(page)
  await expect(action).toBeVisible()

  const before = await page.locator(".mark-all-read-floating").boundingBox()
  await holdAndDragWithMouse(page, centreOf(await action.boundingBox()), { x: -72, y: -48 })

  const after = await page.locator(".mark-all-read-floating").boundingBox()
  expect(after.x).toBeLessThan(before.x - 32)
  expect(after.y).toBeLessThan(before.y - 16)
  expect(await getMutationRequests(mock)).toHaveLength(0)
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()

  // A hold without a drag offers Restore position (the pill was moved).
  await holdAndRelease(page, centreOf(await action.boundingBox()))
  const restorePosition = page.getByRole("button", { name: "Restore position", exact: true })
  await expect(restorePosition).toBeVisible()
  await restorePosition.click()
  await expect(page.locator(".mark-all-read-floating")).not.toHaveClass(
    /mark-all-read-floating--active/,
  )
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("newsflux:ux-reach-01:mark-all-read-position")),
    )
    .toBeNull()
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()
  expect(await getMutationRequests(mock)).toHaveLength(0)
})

test("UX-REACH-01: a real touch long-press drag never activates Mark All", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/all",
    width: 466,
    height: 844,
    touch: true,
    settings: { skipMarkAllReadConfirmation: false },
  })
  const action = getAction(page)
  const floating = page.locator(".mark-all-read-floating")
  const before = await floating.boundingBox()
  const client = await page.context().newCDPSession(page)

  await holdAndDragWithTouch(client, page, centreOf(await action.boundingBox()), {
    x: -64,
    y: -40,
  })

  const after = await floating.boundingBox()
  expect(after.x).toBeLessThan(before.x - 32)
  expect(after.y).toBeLessThan(before.y - 16)
  expect(await getMutationRequests(mock)).toHaveLength(0)
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()

  // Holding without dragging releases into the position popover, never into Mark all.
  const start = centreOf(await action.boundingBox())
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: start.x, y: start.y }],
  })
  await page.waitForTimeout(HOLD_MS)
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  const restorePosition = page.getByRole("button", { name: "Restore position", exact: true })
  await expect(restorePosition).toBeVisible()
  await restorePosition.tap()
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("newsflux:ux-reach-01:mark-all-read-position")),
    )
    .toBeNull()
  expect(await getMutationRequests(mock)).toHaveLength(0)
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()
  await client.detach()
})

test("UX-REACH-01: a quick scroll gesture starting on the control cancels the hold and moves nothing", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({ path: "/all", width: 466, height: 844, touch: true })
  const action = getAction(page)
  const floating = page.locator(".mark-all-read-floating")
  const before = await floating.boundingBox()
  const start = centreOf(await action.boundingBox())
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x, start.y - 40, { steps: 4 })
  await page.waitForTimeout(HOLD_MS)
  await page.mouse.move(start.x, start.y - 80, { steps: 4 })
  await page.mouse.up()
  const after = await floating.boundingBox()
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1)
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)
  expect(await getMutationRequests(mock)).toHaveLength(0)
})

test("UX-REACH-01: pointer cancellation restores the origin and suppresses activation", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/all",
    width: 466,
    height: 844,
    touch: true,
    settings: { skipMarkAllReadConfirmation: false },
  })
  const action = getAction(page)
  const floating = page.locator(".mark-all-read-floating")
  const before = await floating.boundingBox()
  const start = centreOf(await action.boundingBox())

  for (const cancellation of ["pointercancel", "lostpointercapture"]) {
    await action.evaluate((element) => {
      element.addEventListener(
        "pointerdown",
        (event) => {
          globalThis.__uxReachPointerId = event.pointerId
        },
        { once: true },
      )
    })
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.waitForTimeout(HOLD_MS)
    await page.mouse.move(start.x + 60, start.y + 40, { steps: 4 })
    await action.evaluate((element, type) => {
      element.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: globalThis.__uxReachPointerId }),
      )
    }, cancellation)
    await page.mouse.up()

    const after = await floating.boundingBox()
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1)
    expect(await getMutationRequests(mock)).toHaveLength(0)
    await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()
  }
})

test("UX-REACH-01: ordinary scrolling and a touch tap preserve the existing confirmation flow", async ({
  openApp,
  mock,
}) => {
  // The confirmation is opt-in now (Undo is the default safety net); the flow itself is unchanged.
  const { page } = await openApp({
    path: "/all",
    width: 466,
    height: 844,
    touch: true,
    settings: { skipMarkAllReadConfirmation: false },
  })
  const action = getAction(page)

  await expect(action).toBeVisible()
  expect(await getMutationRequests(mock)).toHaveLength(0)

  const scrollArea = page.locator(".adaptive-scroll-area-native").first()
  const scrollBounds = await scrollArea.boundingBox()
  const initialScrollTop = await scrollArea.evaluate((element) => element.scrollTop)
  await page.mouse.move(scrollBounds.x + scrollBounds.width / 2, scrollBounds.y + 300)
  await page.mouse.wheel(0, 240)
  await expect
    .poll(() => scrollArea.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(initialScrollTop)
  expect(await getMutationRequests(mock)).toHaveLength(0)

  const bounds = await action.boundingBox()
  await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeVisible()
  expect(await getMutationRequests(mock)).toHaveLength(0)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()
  expect(await getMutationRequests(mock)).toHaveLength(0)
})

test("UX-REACH-01: keyboard can reposition and reset without losing action activation", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({
    path: "/all",
    width: 884,
    height: 1107,
    touch: true,
    settings: { skipMarkAllReadConfirmation: false },
  })
  const action = getAction(page)
  const floating = page.locator(".mark-all-read-floating")
  const initial = await floating.boundingBox()
  const normalLayoutOrigin = await page.evaluate(() => {
    const wrapper = document.querySelector(".mark-all-read-floating")
    const actionButton = wrapper.querySelector(".arco-btn-shape-circle")
    const hadFloatingClass = wrapper.classList.contains("mark-all-read-floating--active")
    const { left, top } = wrapper.style

    wrapper.classList.remove("mark-all-read-floating--active")
    wrapper.style.removeProperty("left")
    wrapper.style.removeProperty("top")
    const rect = actionButton.getBoundingClientRect()
    const origin = { x: rect.x, y: rect.y, width: rect.width, height: rect.height }

    if (hadFloatingClass) {
      wrapper.classList.add("mark-all-read-floating--active")
    }
    wrapper.style.left = left
    wrapper.style.top = top
    return origin
  })
  expect(initial.x, "default position follows the live FooterPanel origin").toBeCloseTo(
    normalLayoutOrigin.x,
    0,
  )
  expect(initial.y, "default position follows the live FooterPanel origin").toBeCloseTo(
    normalLayoutOrigin.y,
    0,
  )
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)

  await action.focus()
  // The control starts on the trailing edge of the list, so it can only move toward the leading side.
  await page.keyboard.press("Shift+ArrowLeft")
  expect(await action.evaluate((element) => getComputedStyle(element).outlineWidth)).toBe("2px")
  await expect(action).toHaveAttribute("aria-describedby", "mark-all-read-position-help")
  const moved = await floating.boundingBox()
  expect(moved.x).toBeLessThan(initial.x)
  expect(await getMutationRequests(mock)).toHaveLength(0)

  await page.keyboard.press("Shift+F10")
  const restorePosition = page.getByRole("button", { name: "Restore position", exact: true })
  await expect(restorePosition).toBeVisible()
  await expect(restorePosition).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)
  await expect(floating).toHaveCSS("position", "relative")
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("newsflux:ux-reach-01:mark-all-read-position")),
    )
    .toBeNull()
  const reset = await action.boundingBox()
  expect(Math.abs(reset.x - normalLayoutOrigin.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(reset.y - normalLayoutOrigin.y)).toBeLessThanOrEqual(1)
  expect(await getMutationRequests(mock)).toHaveLength(0)
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()

  await page.reload()
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)
  await expect(floating).toHaveCSS("position", "relative")

  await action.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeVisible()
  const cancel = page.getByRole("button", { name: "Cancel" })
  await cancel.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()
  expect(await getMutationRequests(mock)).toHaveLength(0)
})

test("UX-REACH-01: skip-confirmation still executes once, and Undo restores the synthetic unread state", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({ path: "/all", width: 390, height: 844, touch: true })
  const action = getAction(page)

  await page.addInitScript(() => {
    const settings = JSON.parse(localStorage.getItem("settings") ?? "{}")
    localStorage.setItem(
      "settings",
      JSON.stringify({ ...settings, skipMarkAllReadConfirmation: true }),
    )
  })
  await page.reload()
  await expect(action).toBeVisible()
  await expect(action).not.toHaveAttribute("aria-expanded", "true")
  await action.click()
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()
  await expect.poll(() => getMutationRequests(mock)).toHaveLength(1)
  await expect
    .poll(async () => {
      const readIds = await mock.readIds()
      return readIds.length
    })
    .toBeGreaterThan(0)
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible()
  const floatingBounds = await page.locator(".mark-all-read-floating").boundingBox()
  const undoBounds = await page.getByRole("button", { name: "Undo", exact: true }).boundingBox()
  const toastOverlapsFloatingControl =
    floatingBounds.x < undoBounds.x + undoBounds.width &&
    floatingBounds.x + floatingBounds.width > undoBounds.x &&
    floatingBounds.y < undoBounds.y + undoBounds.height &&
    floatingBounds.y + floatingBounds.height > undoBounds.y
  expect(toastOverlapsFloatingControl).toBe(false)
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  await expect
    .poll(async () => {
      const readIds = await mock.readIds()
      return readIds.length
    })
    .toBe(0)
  await expect.poll(() => getMutationRequests(mock)).toHaveLength(2)
})

test("UX-REACH-01: a failed bulk request leaves the list unchanged and the action retryable", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({ path: "/all", width: 390, height: 844, touch: true })
  const action = getAction(page)

  await page.addInitScript(() => {
    const settings = JSON.parse(localStorage.getItem("settings") ?? "{}")
    localStorage.setItem(
      "settings",
      JSON.stringify({ ...settings, skipMarkAllReadConfirmation: true }),
    )
  })
  await page.reload()
  await expect(action).toBeVisible()
  await expect(action).not.toHaveAttribute("aria-expanded", "true")

  let failedMutationRequests = 0
  await page.route("**/v1/entries**", async (route) => {
    if (route.request().method() === "PUT" && failedMutationRequests === 0) {
      failedMutationRequests += 1
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error_message: "synthetic mutation failure" }),
      })
      return
    }
    await route.continue()
  })

  await action.click()
  await expect(page.getByText("Could not mark articles as read in All articles")).toBeVisible()
  await expect(action).toBeEnabled()
  expect(await mock.readIds()).toHaveLength(0)
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeHidden()
  expect(failedMutationRequests).toBe(1)
  expect(await getMutationRequests(mock)).toHaveLength(0)

  await action.click()
  await expect
    .poll(async () => {
      const readIds = await mock.readIds()
      return readIds.length
    })
    .toBeGreaterThan(0)
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible()
  expect(await getMutationRequests(mock)).toHaveLength(1)
})

test("UX-REACH-01: the floating action preserves its disabled and loading states", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({ path: "/all", width: 466, height: 844, touch: true })
  const action = getAction(page)

  await page.addInitScript(() => {
    const settings = JSON.parse(localStorage.getItem("settings") ?? "{}")
    localStorage.setItem(
      "settings",
      JSON.stringify({ ...settings, skipMarkAllReadConfirmation: true }),
    )
  })
  await page.reload()
  await expect(action).toBeVisible()
  await expect(action).not.toHaveAttribute("aria-expanded", "true")

  let markRequestStarted
  let releaseMarkRequest
  const started = new Promise((resolve) => {
    markRequestStarted = resolve
  })
  const waitForRelease = new Promise((resolve) => {
    releaseMarkRequest = resolve
  })
  await page.route("**/v1/entries", async (route) => {
    if (route.request().method() === "PUT") {
      markRequestStarted()
      await waitForRelease
    }
    await route.continue()
  })

  await action.click()
  await started
  await expect(action).toBeDisabled()
  await expect(action).toHaveAttribute("aria-busy", "true")
  releaseMarkRequest()
  await expect.poll(() => getMutationRequests(mock)).toHaveLength(1)
})

test("UX-REACH-01: resize clamps and restores the local position; History keeps Mark All hidden", async ({
  openApp,
  mock,
}) => {
  const { page } = await openApp({ path: "/all", width: 540, height: 720, touch: true })
  const action = getAction(page)
  const floating = page.locator(".mark-all-read-floating")
  await expect(action).toBeVisible()
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)

  await page.evaluate(() => {
    localStorage.setItem("newsflux:ux-reach-01:mark-all-read-position", "not-json")
  })
  await page.reload()
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)

  // Simulate a Duo closed → open → closed viewport transition without claiming physical-device coverage.
  await page.evaluate(() => {
    localStorage.setItem(
      "newsflux:ux-reach-01:mark-all-read-position",
      JSON.stringify({ version: 1, x: 0, y: 0.5 }),
    )
  })
  await page.setViewportSize({ width: 1119, height: 611 })
  await expect(action).toBeVisible()
  const unfoldedFloating = floating
  const unfoldedBounds = await unfoldedFloating.boundingBox()
  const desktopSidebar = await page.locator(".desktop-sidebar-slot .sidebar").boundingBox()
  expect(unfoldedBounds).not.toBeNull()
  expect(desktopSidebar).not.toBeNull()
  expect(unfoldedBounds.x).toBeGreaterThanOrEqual(desktopSidebar.x + desktopSidebar.width)
  expect(unfoldedBounds.x + unfoldedBounds.width).toBeLessThanOrEqual(1119)

  const unfoldedBeforeDrag = await unfoldedFloating.boundingBox()
  const client = await page.context().newCDPSession(page)
  await holdAndDragWithTouch(client, page, centreOf(await action.boundingBox()), { x: 64, y: 24 })
  const unfoldedAfterDrag = await unfoldedFloating.boundingBox()
  expect(unfoldedAfterDrag.x).toBeGreaterThan(unfoldedBeforeDrag.x + 32)
  expect(await getMutationRequests(mock)).toHaveLength(0)
  await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()
  await client.detach()

  await page.setViewportSize({ width: 540, height: 720 })
  await expect(action).toBeVisible()
  const refoldedBounds = await unfoldedFloating.boundingBox()
  expect(refoldedBounds.x).toBeGreaterThanOrEqual(0)
  expect(refoldedBounds.x + refoldedBounds.width).toBeLessThanOrEqual(540)
  expect(await getMutationRequests(mock)).toHaveLength(0)

  const gripless = centreOf(await action.boundingBox())
  await holdAndDragWithMouse(page, gripless, { x: 4000 - gripless.x, y: 4000 - gripless.y })
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("newsflux:ux-reach-01:mark-all-read-position")),
    )
    .not.toBeNull()

  await page.setViewportSize({ width: 466, height: 500 })
  await expect
    .poll(async () => {
      const bounds = await floating.boundingBox()
      return Boolean(
        bounds &&
        bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= 466 &&
        bounds.y + bounds.height <= 500,
      )
    })
    .toBe(true)
  const resized = await floating.boundingBox()
  expect(resized.x).toBeGreaterThanOrEqual(0)
  expect(resized.y).toBeGreaterThanOrEqual(0)
  expect(resized.x + resized.width).toBeLessThanOrEqual(466)
  expect(resized.y + resized.height).toBeLessThanOrEqual(500)

  await page.reload()
  await expect(action).toBeVisible()
  await expect(floating).toHaveClass(/mark-all-read-floating--active/)
  await holdAndRelease(page, centreOf(await action.boundingBox()))
  const restoredAfterReload = page.getByRole("button", { name: "Restore position", exact: true })
  await expect(restoredAfterReload).toBeVisible()
  await restoredAfterReload.click()
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("newsflux:ux-reach-01:mark-all-read-position")),
    )
    .toBeNull()

  for (const viewport of [
    { width: 1119, height: 611 },
    { width: 540, height: 720 },
  ]) {
    await page.setViewportSize(viewport)
    await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)
    const dockedOrigin = await page.evaluate(() => {
      const button = document.querySelector(".mark-all-read-floating .arco-btn-shape-circle")
      const root = document.querySelector(".mark-all-read-floating")
      const buttonRect = button.getBoundingClientRect()
      const rootRect = root.getBoundingClientRect()
      return { buttonX: buttonRect.x, buttonY: buttonRect.y, rootX: rootRect.x, rootY: rootRect.y }
    })
    expect(dockedOrigin.rootX).toBe(dockedOrigin.buttonX)
    expect(dockedOrigin.rootY).toBe(dockedOrigin.buttonY)
  }

  await page.reload()
  await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)
  await page.goto("/feed/1")
  await expect(action).toBeVisible()
  await page.goto("/all/entry/1")
  await expect(action).toBeHidden()
  await page.goto("/history")
  await expect(action).toBeHidden()
})

test("UX-REACH-01: fine-pointer desktop retains the existing conventional FooterPanel control", async ({
  openApp,
  mock,
}) => {
  for (const { width, height, expectedControlSize } of [
    { width: 390, height: 844, expectedControlSize: 48 },
    { width: 1440, height: 900, expectedControlSize: 32 },
  ]) {
    const { page } = await openApp({ path: "/all", width, height })
    const action = getAction(page)
    const floating = page.locator(".mark-all-read-floating")

    await expect(action).toBeVisible()
    await expect(floating).toHaveCSS(
      "position",
      isCompactViewport(width, height) ? "fixed" : "relative",
    )
    await expect(floating).not.toHaveClass(/mark-all-read-floating--active/)
    await expect(page.locator(".mark-all-read-drag-handle")).toHaveCount(0)
    const bounds = await action.boundingBox()
    const initialPosition = await floating.boundingBox()
    if (isCompactViewport(width, height)) {
      expect(bounds.width).toBeGreaterThanOrEqual(expectedControlSize)
    } else {
      expect(bounds.width).toBe(expectedControlSize)
    }
    expect(bounds.height).toBe(expectedControlSize)
    expect(bounds.x).toBe(initialPosition.x)
    expect(bounds.y).toBe(initialPosition.y)

    // Both layouts dock the control on the trailing edge (tab bar pill / list control rail).
    const dragX = -72
    await holdAndDragWithMouse(page, centreOf(bounds), { x: dragX, y: -48 })

    await expect(floating).toHaveCSS("position", "fixed")
    await expect(floating).toHaveClass(/mark-all-read-floating--active/)
    const afterMouseDrag = await floating.boundingBox()
    expect(afterMouseDrag.x).toBeLessThan(initialPosition.x - 32)
    expect(afterMouseDrag.y).toBeLessThan(initialPosition.y - 16)
    expect(await getMutationRequests(mock)).toHaveLength(0)
    await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()

    if (width === 1440) {
      const penPoint = centreOf(await action.boundingBox())
      const penX = penPoint.x
      const penY = penPoint.y
      const client = await page.context().newCDPSession(page)
      await client.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: penX,
        y: penY,
        pointerType: "pen",
      })
      await client.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        button: "left",
        buttons: 1,
        x: penX,
        y: penY,
        pointerType: "pen",
      })
      await page.waitForTimeout(HOLD_MS)
      await client.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        buttons: 1,
        x: penX + 56,
        y: penY + 24,
        pointerType: "pen",
      })
      await client.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        button: "left",
        buttons: 0,
        x: penX + 56,
        y: penY + 24,
        pointerType: "pen",
      })
      await expect
        .poll(async () => {
          const position = await floating.boundingBox()
          return position?.x
        })
        .toBeGreaterThan(afterMouseDrag.x + 24)
      expect(await getMutationRequests(mock)).toHaveLength(0)
      await expect(page.getByText("Mark all as read?", { exact: true })).toBeHidden()
      await client.detach()
    }
  }
})

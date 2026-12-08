import { expect, test } from "#e2e/support/fixtures.js"

test("UX-REACH-01: diagnostic wide touch trace", async ({ openApp }) => {
  const { page } = await openApp({ path: "/all", width: 1280, height: 800, touch: true })
  const action = page.getByRole("button", { name: "Mark all as read" })
  await expect(action).toBeVisible()
  await page.evaluate(() => {
    globalThis.__trace = []
    const button = document.querySelector("button.mark-all-read-action")
    const floating = document.querySelector(".mark-all-read-floating")
    const t0 = performance.now()
    const log = (text) => globalThis.__trace.push(`${Math.round(performance.now() - t0)} ${text}`)
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "lostpointercapture",
      "gotpointercapture",
      "touchstart",
      "touchmove",
      "touchend",
      "touchcancel",
      "contextmenu",
      "click",
    ]) {
      button.addEventListener(
        type,
        (event) => log(`${type} ${event.pointerType ?? ""} target=${event.target.tagName}`),
        {
          capture: true,
        },
      )
    }
    new MutationObserver(() =>
      log(
        `mutation connected=${button.isConnected} class=${floating.className} style=${floating.getAttribute("style")}`,
      ),
    ).observe(floating, { attributes: true, subtree: true, childList: true })
    log(`touch-action=${getComputedStyle(button).touchAction}`)
  })
  const box = await action.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const client = await page.context().newCDPSession(page)
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x, y }],
  })
  await page.waitForTimeout(700)
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ id: 1, x: x + 64, y: y + 24 }],
  })
  await page.waitForTimeout(100)
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  const trace = await page.evaluate(() => globalThis.__trace)
  console.log(`DIAG-TRACE\n${trace.join("\n")}\nDIAG-END`)
  console.log(
    `DIAG-BOX ${JSON.stringify({ box, after: await page.locator(".mark-all-read-floating").boundingBox() })}`,
  )
})

test("UX-REACH-01: diagnostic popover trace", async ({ openApp }) => {
  const { page } = await openApp({
    path: "/all",
    width: 466,
    height: 844,
    touch: true,
    settings: { skipMarkAllReadConfirmation: false },
  })
  const action = page.getByRole("button", { name: "Mark all as read" })
  await expect(action).toBeVisible()
  const client = await page.context().newCDPSession(page)
  const centre = async () => {
    const box = await action.boundingBox()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  let p = await centre()
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: p.x, y: p.y }],
  })
  await page.waitForTimeout(600)
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ id: 1, x: p.x - 64, y: p.y - 40 }],
  })
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  p = await centre()
  await page.evaluate(() => {
    globalThis.__events = []
    const t0 = performance.now()
    for (const type of [
      "pointerdown",
      "pointerup",
      "mousedown",
      "mouseup",
      "click",
      "touchstart",
      "touchend",
      "contextmenu",
      "scroll",
      "blur",
    ]) {
      document.addEventListener(
        type,
        (event) =>
          globalThis.__events.push(
            `${Math.round(performance.now() - t0)} ${type} ${String(event.target?.className).slice(0, 40)}`,
          ),
        true,
      )
    }
  })
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: p.x, y: p.y }],
  })
  await page.waitForTimeout(600)
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  const samples = []
  for (let i = 0; i < 6; i += 1) {
    samples.push(
      await page.evaluate(() => {
        const restore = document.querySelector(".mark-all-read-restore-position")
        if (!restore) {
          return "no restore button"
        }
        const rect = restore.getBoundingClientRect()
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        )
        const popup = restore.closest(".arco-trigger-popup")
        return JSON.stringify({
          rect: [rect.left, rect.top, rect.width, rect.height],
          hit: hit?.className?.toString().slice(0, 60),
          hitIsRestore: restore.contains(hit),
          popupZ: popup && getComputedStyle(popup).zIndex,
          popupOpacity: popup && getComputedStyle(popup).opacity,
          popupPointer: popup && getComputedStyle(popup).pointerEvents,
          popupStyle: popup?.getAttribute("style"),
        })
      }),
    )
    await page.waitForTimeout(150)
  }
  const events = await page.evaluate(() => globalThis.__events)
  console.log(`DIAG2\n${samples.join("\n")}\n${events.join("\n")}\nDIAG2-END`)
  await client.detach()
})

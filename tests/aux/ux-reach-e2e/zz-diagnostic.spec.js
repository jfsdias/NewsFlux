import { expect, test } from "#e2e/support/fixtures.js"

test("UX-REACH-01: diagnostic touch event trace", async ({ openApp }) => {
  const { page } = await openApp({ path: "/all", width: 466, height: 844, touch: true })
  const action = page.getByRole("button", { name: "Mark all as read" })
  await expect(action).toBeVisible()
  await page.evaluate(() => {
    globalThis.__trace = []
    const button = document.querySelector("button.mark-all-read-action")
    const t0 = performance.now()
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
        (event) =>
          globalThis.__trace.push(
            `${Math.round(performance.now() - t0)} ${type} ${event.pointerType ?? ""} cancelable=${event.cancelable} defaultPrevented=${event.defaultPrevented}`,
          ),
        { capture: true },
      )
    }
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
    touchPoints: [{ id: 1, x: x - 30, y: y - 20 }],
  })
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ id: 1, x: x - 64, y: y - 40 }],
  })
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  const trace = await page.evaluate(() => globalThis.__trace)
  console.log(`DIAG-TRACE\n${trace.join("\n")}\nDIAG-END`)
  const after = await page.locator(".mark-all-read-floating").boundingBox()
  console.log(`DIAG-BOX ${JSON.stringify({ box, after })}`)
})

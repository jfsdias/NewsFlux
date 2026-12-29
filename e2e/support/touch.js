/**
 * One finger across the page, by real touch events (Chromium only). `whileHeld` runs before the
 * finger is lifted.
 */
export const dispatchDrag = async (page, { from, stepMs = 0, to, whileHeld }) => {
  const client = await page.context().newCDPSession(page)
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, ...from }],
  })
  const steps = 8
  for (let step = 1; step <= steps; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          id: 1,
          x: from.x + ((to.x - from.x) * step) / steps,
          y: from.y + ((to.y - from.y) * step) / steps,
        },
      ],
    })
    if (stepMs > 0) {
      await page.waitForTimeout(stepMs)
    }
  }
  await whileHeld?.()
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await client.detach()
}

/** One finger down the page. */
export const dispatchPull = (page, { fromY, toY, whileHeld, x = 200 }) =>
  dispatchDrag(page, { from: { x, y: fromY }, to: { x, y: toY }, whileHeld })

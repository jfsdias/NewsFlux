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

/** Waits for a list to stop sliding: a tap while it slides only stops it, as on a phone. */
export const scrollStandsStill = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        let timer
        const wait = () => {
          clearTimeout(timer)
          timer = setTimeout(() => {
            document.removeEventListener("scroll", wait, true)
            resolve()
          }, 200)
        }
        document.addEventListener("scroll", wait, true)
        wait()
      }),
  )

/**
 * A tap on a row of a long list. The list takes no taps while it scrolls, and `locator.tap()`
 * scrolls again before every retry, so one miss there never recovers: here the row comes to rest
 * in the middle first, and the finger goes down where it is.
 */
export const tapAtRest = async (page, row) => {
  await row.evaluate((node) => node.scrollIntoView({ block: "center" }))
  await scrollStandsStill(page)
  const { hit, x, y } = await row.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect()
    const point = { x: left + width / 2, y: top + height / 2 }
    return { ...point, hit: node.contains(document.elementFromPoint(point.x, point.y)) }
  })
  if (!hit) {
    throw new Error("The row is covered where the finger would go down")
  }
  await page.touchscreen.tap(x, y)
}

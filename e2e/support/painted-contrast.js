/**
 * The lowest WCAG contrast of a text against what is really painted behind it: the text is made
 * transparent, its rectangle photographed, and its colour compared with every pixel there.
 */
export const paintedContrast = async (page, selector) => {
  const { box, color } = await page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const text = range.getBoundingClientRect()
      // Only what shows: a label kept for screen readers goes on past the box that clips it.
      const own = element.getBoundingClientRect()
      const x = Math.max(text.left, own.left)
      const y = Math.max(text.top, own.top)
      const width = Math.min(text.right, own.right) - x
      const height = Math.min(text.bottom, own.bottom) - y
      const probe = document.createElement("canvas").getContext("2d")
      probe.fillStyle = getComputedStyle(element).color
      probe.fillRect(0, 0, 1, 1)
      return {
        box: { height, width, x, y },
        color: [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3),
      }
    })
  const style = await page.addStyleTag({
    content: `${selector}, ${selector} * { color: transparent !important; transition: none !important; }
      ${selector}::before { background: none !important; }`,
  })
  await page.waitForTimeout(250)
  // On a slow machine the frame without the text can come later than that.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      }),
  )
  const shot = await page.screenshot({ clip: box })
  await style.evaluate((element) => element.remove())
  return page.evaluate(
    async ({ data, rgb }) => {
      const bytes = Uint8Array.from(atob(data), (character) => character.codePointAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")
      context.drawImage(bitmap, 0, 0)
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data
      // eslint-disable-next-line unicorn/consistent-function-scoping -- Runs inside the page.
      const luminance = (channels) => {
        const [r, g, b] = channels.map((value) => {
          const channel = value / 255
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const text = luminance(rgb)
      let lowest = Number.POSITIVE_INFINITY
      for (let index = 0; index < pixels.length; index += 4) {
        const back = luminance([pixels[index], pixels[index + 1], pixels[index + 2]])
        lowest = Math.min(lowest, (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05))
      }
      return lowest
    },
    { data: shot.toString("base64"), rgb: color },
  )
}

/** Every photo as one flat colour, the least favourable one for the text over it. */
export const solidPhotos = (context, color) =>
  context.route(/\/img\//, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="${color}"/></svg>`,
    }),
  )

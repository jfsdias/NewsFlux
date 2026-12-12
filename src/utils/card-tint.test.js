import assert from "node:assert/strict"
import test from "node:test"

const {
  clampTint,
  contrastRatio,
  deriveCardTint,
  fallbackTint,
  hexToRgb,
  LIGHT_TINT_C_MAX,
  oklchToSrgb,
  ON_TINT_DARK,
  ON_TINT_LIGHT,
  pickDominantColor,
  pickOnTint,
  srgbToOklch,
} = await import(new URL("card-tint.js", import.meta.url))

// Reference values below were read from Chromium's own colour engine (CSS `oklch()` painted on a
// canvas, and `color-mix(in oklch, …)` for the forward conversion), not from this module.
const near = (actual, expected, tolerance, label) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected} ± ${tolerance}, got ${actual}`,
  )
const nearRgb = (actual, expected) => {
  assert.equal(actual.length, 3)
  for (const [index, channel] of expected.entries()) {
    near(actual[index], channel, 1, `channel ${index}`)
  }
}

test("TINT-1: sRGB converts to OKLCH like the browser does", () => {
  const red = srgbToOklch([255, 0, 0])
  near(red.l, 0.627966, 0.001, "red L")
  near(red.c, 0.257704, 0.001, "red C")
  near(red.h, 29.2346, 0.1, "red h")

  const blue = srgbToOklch([0, 0, 255])
  near(blue.l, 0.451981, 0.001, "blue L")
  near(blue.c, 0.31321, 0.001, "blue C")
  near(blue.h, 264.051, 0.1, "blue h")

  const teal = srgbToOklch([40, 140, 150])
  near(teal.l, 0.588816, 0.001, "teal L")
  near(teal.c, 0.0893307, 0.001, "teal C")
  near(teal.h, 204.887, 0.1, "teal h")

  const white = srgbToOklch([255, 255, 255])
  near(white.l, 1, 0.001, "white L")
  near(white.c, 0, 0.001, "white C")
})

test("TINT-2: OKLCH converts back to the sRGB pixels Chromium paints", () => {
  nearRgb(oklchToSrgb({ l: 0.3, c: 0.06, h: 29.2338851 }), [71, 33, 28])
  nearRgb(oklchToSrgb({ l: 0.3, c: 0.06, h: 264.052 }), [30, 45, 76])
  nearRgb(oklchToSrgb({ l: 0.27, c: 0.05, h: 60 }), [56, 32, 10])
  nearRgb(oklchToSrgb({ l: 0.27, c: 0.05, h: 150 }), [18, 45, 25])
  nearRgb(oklchToSrgb({ l: 0.27, c: 0.05, h: 330 }), [52, 29, 50])
})

test("TINT-3: the clamp keeps tints deep and quiet (L 0.22–0.30, C ≤ 0.06), hue untouched", () => {
  assert.deepEqual(clampTint({ l: 0.627966, c: 0.257704, h: 29.2346 }), {
    l: 0.3,
    c: 0.06,
    h: 29.2346,
  })
  assert.deepEqual(clampTint({ l: 0.1, c: 0.02, h: 200 }), { l: 0.22, c: 0.02, h: 200 })
  assert.deepEqual(clampTint({ l: 0.25, c: 0.04, h: 120 }), { l: 0.25, c: 0.04, h: 120 })
  assert.deepEqual(clampTint({ l: 0.9, c: 0.3, h: 330 }), { l: 0.3, c: 0.06, h: 330 })
})

test("TINT-4: contrast ratio follows WCAG 2 relative luminance", () => {
  near(contrastRatio([255, 255, 255], [0, 0, 0]), 21, 0.001, "white/black")
  near(contrastRatio([0, 0, 0], [255, 255, 255]), 21, 0.001, "order-independent")
  near(contrastRatio([119, 119, 119], [255, 255, 255]), 4.478, 0.005, "#777/white")
  near(contrastRatio([118, 118, 118], [255, 255, 255]), 4.542, 0.005, "#767676/white")
  near(contrastRatio([10, 20, 30], [10, 20, 30]), 1, 0.001, "same colour")
})

test("TINT-5: text on tint is the light cream unless it would fall below 4.5:1", () => {
  assert.equal(ON_TINT_LIGHT, "#F6EFE4")
  assert.equal(ON_TINT_DARK, "#17120E")
  assert.equal(pickOnTint([71, 33, 28]), ON_TINT_LIGHT)
  // A light tint cannot carry cream text: the dark ink takes over.
  assert.equal(pickOnTint([230, 218, 202]), ON_TINT_DARK)
  assert.equal(pickOnTint([255, 255, 255]), ON_TINT_DARK)
})

test("TINT-6: every clamped tint carries the cream text at ≥ 4.5:1, whatever the hue", () => {
  const cream = hexToRgb(ON_TINT_LIGHT)
  assert.deepEqual(cream, [246, 239, 228])
  for (const source of [
    [255, 0, 0],
    [255, 255, 0],
    [0, 255, 0],
    [0, 255, 255],
    [0, 0, 255],
    [255, 0, 255],
    [250, 250, 250],
    [12, 12, 12],
  ]) {
    const result = deriveCardTint({ rgb: source, feedId: 1 })
    assert.equal(result.onTint, ON_TINT_LIGHT, `on-tint for ${source}`)
    assert.ok(
      contrastRatio(hexToRgb(result.tint), cream) >= 4.5,
      `contrast for ${source}: ${result.tint}`,
    )
  }
})

test("TINT-7: deriveCardTint reports the clamped tint and where it came from", () => {
  const fromImage = deriveCardTint({ rgb: [255, 0, 0], feedId: 3 })
  assert.equal(fromImage.source, "image")
  nearRgb(hexToRgb(fromImage.tint), [71, 33, 28])
  assert.equal(fromImage.onTint, ON_TINT_LIGHT)

  const fromFeed = deriveCardTint({ rgb: null, feedId: 7 })
  assert.equal(fromFeed.source, "feed")
  assert.equal(fromFeed.tint, fallbackTint(7).tint)
})

test("TINT-8: the fallback is a stable pick of six quiet tints by feed id", () => {
  nearRgb(hexToRgb(fallbackTint(7).tint), [56, 32, 10])
  nearRgb(hexToRgb(fallbackTint(13).tint), [56, 32, 10])
  nearRgb(hexToRgb(fallbackTint(2).tint), [18, 45, 25])
  nearRgb(hexToRgb(fallbackTint(5).tint), [52, 29, 50])
  // Missing or odd ids still get a tint (the first one), never a throw.
  assert.equal(fallbackTint(null).tint, fallbackTint(0).tint)
  assert.equal(fallbackTint("x").tint, fallbackTint(0).tint)
  assert.equal(fallbackTint(-1).tint, fallbackTint(5).tint)
})

const pixels = (...runs) => {
  const data = []
  for (const [count, rgba] of runs) {
    for (let index = 0; index < count; index += 1) {
      data.push(...rgba)
    }
  }
  return new Uint8ClampedArray(data)
}

test("DOMINANT-1: the most common non-grey bucket wins, averaged", () => {
  const data = pixels(
    [10, [200, 30, 30, 255]],
    [2, [206, 28, 20, 255]],
    [5, [20, 40, 220, 255]],
    [30, [128, 128, 128, 255]],
  )
  assert.deepEqual(pickDominantColor(data), [201, 30, 28])
})

test("DOMINANT-2: greys, near-black, near-white and transparent pixels never win", () => {
  assert.equal(
    pickDominantColor(
      pixels([20, [128, 128, 128, 255]], [20, [5, 5, 8, 255]], [20, [250, 250, 248, 255]]),
    ),
    null,
  )
  assert.deepEqual(
    pickDominantColor(pixels([50, [255, 0, 0, 0]], [3, [30, 160, 80, 255]])),
    [30, 160, 80],
  )
})

test("DOMINANT-3: ties keep the bucket seen first; empty input is null", () => {
  assert.deepEqual(
    pickDominantColor(pixels([4, [40, 120, 200, 255]], [4, [200, 120, 40, 255]])),
    [40, 120, 200],
  )
  assert.equal(pickDominantColor(new Uint8ClampedArray(0)), null)
  assert.equal(pickDominantColor(null), null)
})

test("TINT-LIGHT: the light theme's tile tint is a pale wash of the same hue, dark text on it", () => {
  for (const rgb of [[255, 0, 0], [20, 120, 40], null]) {
    const { lightTint } = deriveCardTint({ rgb, feedId: 3 })
    const lightRgb = hexToRgb(lightTint)
    const { l, c } = srgbToOklch(lightRgb)
    assert.ok(l > 0.93 && l < 0.98, `${lightTint} lightness ${l}`)
    assert.ok(c <= LIGHT_TINT_C_MAX + 0.005, `${lightTint} chroma ${c}`)
    // The light theme's tertiary text still reads at 4.5:1 on it.
    assert.ok(contrastRatio(lightRgb, hexToRgb("#5a6572")) >= 4.5)
  }
})

/**
 * Visual regression matrix definitions: 4 sizes x 3 themes x 4 accents x 2 languages reduced to
 * an exact 16-row pairwise covering table using OA(16, 4, 4, 2) over GF(4).
 */

export const SIZES = Object.freeze([
  { id: "air-420x912", width: 420, height: 912, touch: true, iPhoneUa: false },
  { id: "fold-closed-475x751", width: 475, height: 751, touch: true, iPhoneUa: false },
  { id: "fold-open-933x704", width: 933, height: 704, touch: true, iPhoneUa: false },
  { id: "duo-open-951x669", width: 951, height: 669, touch: true, iPhoneUa: true },
])

export const THEMES = Object.freeze([
  { id: "light", themeMode: "light", pureBlack: false },
  { id: "dark", themeMode: "dark", pureBlack: false },
  { id: "black", themeMode: "dark", pureBlack: true },
])

export const ACCENTS = Object.freeze(["Blue", "Red", "Green", "Violet"])

export const LANGUAGES = Object.freeze(["en-US", "pt-BR"])

// In the order they are taken.
export const SURFACES = Object.freeze([
  "home",
  "magazine",
  "all",
  "title-picker",
  "sources",
  "settings-appearance",
  "story",
  "catch-up",
])

// GF(4) multiplication table over {0, 1, 2, 3}.
const GF4_MUL = [
  [0, 0, 0, 0],
  [0, 1, 2, 3],
  [0, 2, 3, 1],
  [0, 3, 1, 2],
]

const THEME_BY_LEVEL = [THEMES[0], THEMES[1], THEMES[2], THEMES[1]]
const LANGUAGE_BY_LEVEL = [LANGUAGES[0], LANGUAGES[0], LANGUAGES[1], LANGUAGES[1]]

export const MATRIX_ROWS = Object.freeze(
  Array.from({ length: 16 }, (_, index) => {
    const a = Math.floor(index / 4)
    const b = index % 4
    const size = SIZES[a]
    const accent = ACCENTS[b]
    const theme = THEME_BY_LEVEL[a ^ b]
    const language = LANGUAGE_BY_LEVEL[GF4_MUL[2][a] ^ b]
    const slug = `${String(index + 1).padStart(2, "0")}-${size.id}-${theme.id}-${accent}-${language}`

    return Object.freeze({
      index: index + 1,
      slug,
      size,
      theme,
      accent,
      language,
    })
  }),
)

/**
 * Verifies that every pair of values from any two distinct dimensions appears at least once in
 * `rows`. Returns `{ ok, missing }` where `missing` lists any uncovered pairs.
 */
export const verifyPairwiseCoverage = (rows = MATRIX_ROWS) => {
  const dimensions = [
    ["size", SIZES.map((s) => s.id), (row) => row.size.id],
    ["theme", THEMES.map((t) => t.id), (row) => row.theme.id],
    ["accent", ACCENTS, (row) => row.accent],
    ["language", LANGUAGES, (row) => row.language],
  ]

  const missing = []
  for (let i = 0; i < dimensions.length; i += 1) {
    for (let j = i + 1; j < dimensions.length; j += 1) {
      const [nameA, valuesA, getA] = dimensions[i]
      const [nameB, valuesB, getB] = dimensions[j]
      const seen = new Set(rows.map((row) => `${getA(row)}::${getB(row)}`))
      for (const a of valuesA) {
        for (const b of valuesB) {
          if (!seen.has(`${a}::${b}`)) {
            missing.push(`${nameA}=${a} + ${nameB}=${b}`)
          }
        }
      }
    }
  }

  return { ok: missing.length === 0, missing }
}

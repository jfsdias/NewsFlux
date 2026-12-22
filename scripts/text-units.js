// Consume strings and balanced math functions intact. A cap may opt out of scaling
// without also opting a separate line-height out of the font shorthand.
const textUnits = {
  postcssPlugin: "newsflux-text-units",
  Declaration(decl) {
    if (!/^(?:font(?:-size)?|line-height|--nf-type-.+|--mobile-.*font-size)$/u.test(decl.prop)) {
      return
    }
    let depth = 0
    decl.value = decl.value.replaceAll(
      /"[^"]*"|'[^']*'|(?:min|max|clamp|calc)\(|[()]|(?<![\w.-])(\d*\.?\d+)px\b/gu,
      (token, pixels) => {
        if (token.endsWith("(") && (depth || token !== "(")) {
          depth++
        }
        if (token === ")" && depth) {
          depth--
        }
        return pixels && !depth ? `${Number(pixels) / 16}rem` : token
      },
    )
  },
}

export default textUnits

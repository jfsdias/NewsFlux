const isKnownLimit = (value) => typeof value === "number" && Number.isFinite(value)

const formatTokenLimits = (polyglot, input, output) => {
  const hasInput = isKnownLimit(input)
  const hasOutput = isKnownLimit(output)
  if (hasInput && hasOutput) {
    return polyglot.t("article_intelligence.model_limits_tokens", { input, output })
  }
  if (hasInput) {
    return polyglot.t("article_intelligence.model_limits_input", { input })
  }
  if (hasOutput) {
    return polyglot.t("article_intelligence.model_limits_output", { output })
  }
  return null
}

/** Formats only the known limits for a model; returns null when none are known. */
const formatModelLimits = (polyglot, limits) => {
  if (!limits) {
    return null
  }
  const parts = [
    formatTokenLimits(polyglot, limits.max_input_tokens, limits.max_output_tokens),
    isKnownLimit(limits.requests_per_minute)
      ? polyglot.t("article_intelligence.model_limits_rpm", { rpm: limits.requests_per_minute })
      : null,
  ].filter(Boolean)

  if (parts.length === 0) {
    return null
  }
  return polyglot.t("article_intelligence.model_limits_line", { limits: parts.join(", ") })
}

export default formatModelLimits

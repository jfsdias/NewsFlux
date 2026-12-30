// Closed mapping from catalog price states to messages; an unknown state never shows a price.
const PRICE_MESSAGES = {
  verified_zero: "article_intelligence.price_free",
  verified_paid: "article_intelligence.price_paid",
  operator_declared_zero: "article_intelligence.price_free",
  operator_declared_paid: "article_intelligence.price_paid",
}

/** A model's price for the reader. One that only the operator vouches for says so after it. */
export const formatModelPrice = (polyglot, pricing) => {
  const unconfirmed = polyglot.t("article_intelligence.price_not_verified")
  const key = PRICE_MESSAGES[pricing.status]
  if (!key || pricing.input_usd_per_million === null || pricing.output_usd_per_million === null) {
    return unconfirmed
  }
  const price = polyglot.t(key, {
    input: pricing.input_usd_per_million,
    output: pricing.output_usd_per_million,
  })
  return pricing.status.startsWith("operator_declared") ? `${price} · ${unconfirmed}` : price
}

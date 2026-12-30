import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import Polyglot from "node-polyglot"

/* eslint-disable import/extensions -- Node's native ESM runner requires explicit extensions. */
import { formatModelPrice } from "./model-price.js"
/* eslint-enable import/extensions */

const polyglot = new Polyglot({
  locale: "en",
  phrases: JSON.parse(readFileSync(new URL("../locales/en-US.json", import.meta.url), "utf8")),
})
const price = (status, input = "0", output = "0") =>
  formatModelPrice(polyglot, {
    status,
    input_usd_per_million: input,
    output_usd_per_million: output,
  })

test("a confirmed price is shown alone", () => {
  assert.equal(price("verified_zero"), "Free")
  assert.equal(
    price("verified_paid", "0.1", "0.3"),
    "Paid: US$ 0.1 in, US$ 0.3 out per million tokens",
  )
})

test("a price only the operator declared says it is not confirmed", () => {
  assert.equal(price("operator_declared_zero"), "Free · Price not confirmed")
  assert.equal(
    price("operator_declared_paid", "0.1", "0.3"),
    "Paid: US$ 0.1 in, US$ 0.3 out per million tokens · Price not confirmed",
  )
})

test("any other state, or a price with a number missing, shows no price", () => {
  for (const status of ["mismatch", "gateway_published_only", "unverified", "anything"]) {
    assert.equal(price(status, "0.1", "0.3"), "Price not confirmed", status)
  }
  assert.equal(price("verified_paid", null, "0.3"), "Price not confirmed")
})

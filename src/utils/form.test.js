import assert from "node:assert/strict"
import test from "node:test"

import { validateAndFormatFormFields } from "./form.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const formWith = (values) => ({
  values,
  getFieldsValue: () => values,
  setFieldValue(key, value) {
    values[key] = value
  },
})

test("a form with an empty optional field is valid", () => {
  const form = formWith({ server: " https://rss.example.org ", readerAddress: "", token: "abc" })
  assert.equal(validateAndFormatFormFields(form), false)
  assert.equal(validateAndFormatFormFields(form, ["readerAddress"]), true)
  assert.equal(form.values.server, "https://rss.example.org")
})

test("an empty required field still stops the form", () => {
  const form = formWith({ server: "", readerAddress: "", token: "abc" })
  assert.equal(validateAndFormatFormFields(form, ["readerAddress"]), false)
})

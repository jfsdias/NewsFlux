import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

// eslint-disable-next-line import/extensions, import/no-relative-parent-imports -- Native Node ESM; the same server the e2e scenarios use.
import { createChoicesServer } from "#e2e/support/choices-server.js"

// The examples the service answers in its own tests: what stands for it here must say the same.
const CONTRACT = new URL(
  "../../services/reading_signals/tests/choices_contract.json",
  import.meta.url,
)
const EPOCH = "$epoch"
const PAGE_ITEMS = 2 // as where the service replays them

const withEpoch = (body, epoch) => (body.epoch === EPOCH ? { ...body, epoch } : body)

for (const { name, steps } of JSON.parse(readFileSync(CONTRACT, "utf8"))) {
  test(`the server of the tests answers as the service: ${name}`, () => {
    let time = 0
    let epoch = EPOCH
    const server = createChoicesServer({ now: () => time, pageItems: PAGE_ITEMS })
    for (const [index, { answer, body, now, path, status }] of steps.entries()) {
      time = now
      const given = server.answer(path, withEpoch(body, epoch))
      epoch = given.answer.epoch ?? epoch
      assert.deepEqual(given, { status, answer: withEpoch(answer, epoch) }, `step ${index + 1}`)
    }
  })
}

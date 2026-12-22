import assert from "node:assert/strict"
import test from "node:test"

// eslint-disable-next-line import/extensions -- Node's direct unit runner requires the extension.
import { isAppBadgeAvailable, requestBadgePermission, showAppBadge } from "./app-badge.js"

const installed = (navigator = {}) => ({ navigator: { standalone: true, ...navigator } })

const setAppBadge = () => {}
const answering = (answer) => ({ Notification: { requestPermission: async () => answer } })

test("the badge needs both the Badging API and an installed app", () => {
  assert.equal(isAppBadgeAvailable(installed({ setAppBadge })), true)
  assert.equal(isAppBadgeAvailable(installed()), false)
  assert.equal(isAppBadgeAvailable({ navigator: { setAppBadge } }), false)
})

test("a count is shown, zero clears, and a refusal is silent", async () => {
  const calls = []
  const env = installed({
    setAppBadge: async (count) => calls.push(count),
    clearAppBadge: async () => calls.push("clear"),
  })
  await showAppBadge(12, env)
  await showAppBadge(0, env)
  await showAppBadge(undefined, env)
  assert.deepEqual(calls, [12, "clear", "clear"])
  await showAppBadge(3, installed({ setAppBadge: () => Promise.reject(new Error("refused")) }))
  await showAppBadge(3, installed())
})

test("permission is asked only where notifications exist", async () => {
  assert.equal(await requestBadgePermission({}), true)
  assert.equal(await requestBadgePermission(answering("granted")), true)
  assert.equal(await requestBadgePermission(answering("denied")), false)
})

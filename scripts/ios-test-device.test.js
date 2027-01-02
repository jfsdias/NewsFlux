import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { parse } from "yaml"

import chooseDevice from "./ios-test-device.js"

const runtime = (version, more) => ({
  identifier: `com.apple.CoreSimulator.SimRuntime.iOS-${version.replace(".", "-")}`,
  isAvailable: true,
  platform: "iOS",
  supportedDeviceTypes: [
    { identifier: "com.apple.CoreSimulator.SimDeviceType.iPad-Pro" },
    { identifier: "com.apple.CoreSimulator.SimDeviceType.iPhone-17" },
    { identifier: "com.apple.CoreSimulator.SimDeviceType.iPhone-16" },
  ],
  version,
  ...more,
})

const device = (udid, name, type = "iPhone-17", more = {}) => ({
  udid,
  name,
  isAvailable: true,
  deviceTypeIdentifier: `com.apple.CoreSimulator.SimDeviceType.${type}`,
  ...more,
})

const OLD = runtime("26.2")
const NEW = runtime("26.10")

test("an iPhone of the newest iOS is used, whatever it is called", () => {
  const list = {
    runtimes: [NEW, OLD, runtime("27.0", { isAvailable: false })],
    devices: {
      [OLD.identifier]: [device("old", "iPhone Air")],
      [NEW.identifier]: [
        device("tablet", "iPad Pro", "iPad-Pro"),
        device("gone", "iPhone 15", "iPhone-15", { isAvailable: false }),
        device("pro", "iPhone 17 Pro"),
        device("plain", "iPhone 17"),
      ],
    },
  }

  assert.deepEqual(chooseDevice(list, "26.10"), { udid: "plain" })
})

test("one is created only when the newest iOS has no iPhone", () => {
  const list = { runtimes: [OLD, NEW], devices: { [OLD.identifier]: [device("old", "iPhone")] } }

  assert.deepEqual(chooseDevice(list, "26.10"), {
    runtime: NEW.identifier,
    deviceType: "com.apple.CoreSimulator.SimDeviceType.iPhone-17",
  })
})

test("an iOS newer than Xcode's SDK is passed over", () => {
  const next = runtime("27.0")
  const list = {
    runtimes: [NEW, next],
    devices: {
      [NEW.identifier]: [device("usable", "iPhone")],
      [next.identifier]: [device("too-new", "iPhone")],
    },
  }

  assert.deepEqual(chooseDevice(list, "26.10"), { udid: "usable" })
  assert.deepEqual(chooseDevice({ ...list, runtimes: [next] }, "26.10"), { udid: "too-new" })
  // The same year counts too: 26.10 for the SDK of 26.2, which goes with 26.2.1.
  const patch = runtime("26.2.1")
  const sameYear = {
    runtimes: [NEW, patch],
    devices: { ...list.devices, [patch.identifier]: [device("patch", "iPhone")] },
  }
  assert.deepEqual(chooseDevice(sameYear, "26.2"), { udid: "patch" })
  assert.throws(() => chooseDevice({ runtimes: [], devices: {} }, "26.10"), /no iOS simulator/)
})

test("the iPhone job asks for its simulator and runs again when the choosing changes", () => {
  const workflow = parse(
    readFileSync(new URL("../.github/workflows/native-tests.yaml", import.meta.url), "utf8"),
  )
  const { run } = workflow.jobs.iphone.steps.find((step) => step.name === "Run the unit tests")

  assert.match(run, /device=\$\(node scripts\/ios-test-device\.js\)/)
  assert.match(run, /-destination "platform=iOS Simulator,id=\$device"/)
  assert.doesNotMatch(run, /name=/)
  for (const event of ["pull_request", "push"]) {
    assert.ok(workflow.on[event].paths.includes("scripts/ios-test-device.js"), event)
  }
})

// Prints the id of a simulator for the iPhone unit tests, chosen by asking the runner: an iPhone of
// its newest iOS, created only if there is none. A fixed device name is lost with a new image, and
// asking also wakes the simulator service before xcodebuild needs it.
import { execFileSync } from "node:child_process"
import path from "node:path"
import process from "node:process"
import { pathToFileURL } from "node:url"

const IPHONE_TYPE = ".SimDeviceType.iPhone"

const compareVersions = (a, b) => a.localeCompare(b, "en", { numeric: true })

/**
 * From `simctl list --json` and the version of Xcode's simulator SDK: `{ udid }` of a device to
 * use, or `{ runtime, deviceType }` of one to create. A runtime newer than the SDK is no
 * destination for it, so it is taken only when there is nothing else.
 */
const chooseDevice = ({ runtimes = [], devices = {} }, sdkVersion) => {
  const ios = runtimes
    .filter((runtime) => runtime.isAvailable && runtime.platform === "iOS")
    .toSorted((a, b) => compareVersions(b.version, a.version))
  // A patch release (26.2.1) still goes with the SDK of its version (26.2).
  const usable = ios.filter(
    ({ version }) => compareVersions(version.split(".").slice(0, 2).join("."), sdkVersion) <= 0,
  )
  const [newest] = usable.length > 0 ? usable : ios
  if (!newest) {
    throw new Error("the runner has no iOS simulator runtime")
  }
  const [device] = (devices[newest.identifier] ?? [])
    .filter((one) => one.isAvailable && one.deviceTypeIdentifier.includes(IPHONE_TYPE))
    .toSorted((a, b) => compareVersions(a.name, b.name))
  if (device) {
    return { udid: device.udid }
  }
  // The runtime lists its device types newest first.
  const type = newest.supportedDeviceTypes?.find(({ identifier }) =>
    identifier.includes(IPHONE_TYPE),
  )
  if (!type) {
    throw new Error(`iOS ${newest.version} supports no iPhone`)
  }
  return { runtime: newest.identifier, deviceType: type.identifier }
}

export default chooseDevice

const xcrun = (...args) => execFileSync("xcrun", args, { encoding: "utf8" }).trim()

const main = () => {
  const list = JSON.parse(xcrun("simctl", "list", "--json"))
  const chosen = chooseDevice(list, xcrun("--sdk", "iphonesimulator", "--show-sdk-version"))
  console.log(
    chosen.udid ?? xcrun("simctl", "create", "Unit tests", chosen.deviceType, chosen.runtime),
  )
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main()
}

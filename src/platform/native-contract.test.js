import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import test from "node:test"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const methods = (source, expression) => [...source.matchAll(expression)].map((match) => match[1])
const sources = readdirSync(new URL("../", import.meta.url), { recursive: true })
  .filter((name) => /\.(?:js|jsx)$/.test(name) && !name.endsWith(".test.js"))
  .map((name) => read(`../${name}`))

test("the reader, iPhone and Android agree on bridge methods", () => {
  const swift = read("../../native/ios/App/Native/NewsFluxNative.swift")
  const kotlin = read(
    "../../native/android/app/src/main/java/io/github/jfsdias/newsflux/bridge/NewsFluxNative.kt",
  )
  const swiftList = swift.match(/let pluginMethods:[^=]+=\s*\[([^\]]+)\]/u)?.[1] ?? ""
  const iphone = new Set(methods(swiftList, /"(\w+)"/gu))
  const selectors = new Set(methods(swift, /@objc\s+func\s+(\w+)\(_\s+call:\s+CAPPluginCall\)/gu))
  const android = new Set(methods(kotlin, /@PluginMethod\s+fun\s+(\w+)\(/gu))
  const javascript = new Set(
    sources.flatMap((source) => [
      ...methods(source, /\bcallNative\(\s*"(\w+)"/gu),
      // The playing state chooses between two commands.
      ...methods(source, /\bcallNative\(\s*\w+\s*\?\s*"(\w+)"/gu),
      ...methods(source, /\bcallNative\(\s*\w+\s*\?\s*"\w+"\s*:\s*"(\w+)"/gu),
      ...methods(source, /\bnativeBridge\(\)\??\.(\w+)\(/gu),
      ...methods(
        source,
        /^\s*const\s+(\w+)\s*=\s*(?:nativeBridge\(\)|[^\n]*\bregisterPlugin\("NewsFluxNative"\))/gmu,
      ).flatMap((alias) => methods(source, new RegExp(String.raw`\b${alias}\??\.(\w+)\(`, "gu"))),
    ]),
  )
  // These helpers hold the plugin or pass static method names into callNative.
  for (const [path, pattern] of [
    ["bridge.js", /\b(?:phone|plugin)\.(\w+)\(/gu],
    ["sync.js", /\bsyncChoice\(\s*"(\w+)"/gu],
    ["session-share.js", /\bsend\(\s*"(\w+)"/gu],
  ]) {
    for (const name of methods(read(path), pattern)) {
      javascript.add(name)
    }
  }
  javascript.delete("addListener") // Capacitor supplies event subscriptions.

  const iphoneOnly = { setSummaryStyle: "Siri summaries use the reader's style" }
  const androidOnly = {
    addItem: "launcher pin and tile prompts",
    addableItems: "launcher pin and tile capabilities",
    pinSource: "pins a shortcut in the launcher",
    prepareIntelligence: "downloads the Gemini Nano model",
    prepareServer: "Android local network permission",
  }

  assert.deepEqual(
    [...iphone].filter((name) => !selectors.has(name)),
    [],
    "Swift selectors",
  )
  assert.deepEqual(
    [...iphone].filter((name) => !android.has(name)).toSorted(),
    Object.keys(iphoneOnly),
  )
  assert.deepEqual(
    [...android].filter((name) => !iphone.has(name)).toSorted(),
    Object.keys(androidOnly),
  )
  const native = new Set([...iphone, ...android])
  assert.deepEqual(
    [...javascript].filter((name) => !native.has(name)).toSorted(),
    [],
    "reader calls",
  )
  assert.deepEqual(
    [...native].filter((name) => !javascript.has(name)).toSorted(),
    [],
    "native methods",
  )
})

test("Android and iOS use the same release and build versions", () => {
  const android = read("../../native/android/app/build.gradle")
  const ios = read("../../native/ios/App/NewsFlux.xcconfig")
  const androidCode = android.match(/^\s*versionCode\s+(\d+)\s*$/mu)?.[1]
  const androidVersion = android.match(/^\s*versionName\s+"([^"]+)"\s*$/mu)?.[1]
  const iosCode = ios.match(/^CURRENT_PROJECT_VERSION\s*=\s*(\d+)\s*$/mu)?.[1]
  const iosVersion = ios.match(/^MARKETING_VERSION\s*=\s*(\S+)\s*$/mu)?.[1]
  assert.ok(
    androidCode && androidVersion && iosCode && iosVersion,
    "both version pairs are present",
  )
  assert.equal(androidCode, iosCode, "build numbers")
  assert.equal(androidVersion, iosVersion, "release versions")
})

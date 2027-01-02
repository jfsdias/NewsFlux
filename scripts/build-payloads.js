import { readFileSync } from "node:fs"
import path from "node:path"
import { gzipSync } from "node:zlib"

const HOME_ROUTE_MODULES = [
  "src/pages/RouterProtect.jsx",
  "src/pages/AuthenticatedApp.jsx",
  "src/pages/ErrorPage.jsx",
  "src/pages/Home.jsx",
]

export const staticAssetClosure = (manifest, roots) => {
  const files = new Set()
  const visited = new Set()
  const visit = (key) => {
    if (visited.has(key)) {
      return
    }
    const entry = manifest[key]
    if (!entry) {
      throw new Error(`Missing build manifest entry: ${key}`)
    }
    visited.add(key)
    files.add(entry.file)
    for (const file of entry.css ?? []) {
      files.add(file)
    }
    for (const imported of entry.imports ?? []) {
      visit(imported)
    }
  }
  for (const key of roots) {
    visit(key)
  }
  return files
}

export const measureBuildPayloads = (directory) => {
  const read = (name) => readFileSync(path.join(directory, name))
  const manifest = JSON.parse(read(".vite/manifest.json"))
  const initial = staticAssetClosure(manifest, ["index.html", ...HOME_ROUTE_MODULES])
  const html = read("index.html").toString()
  const htmlScriptsAndStyles = html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)
  const startPath = new URL(
    JSON.parse(read("manifest.webmanifest")).start_url,
    "https://build.invalid",
  ).pathname
  for (const [, href] of htmlScriptsAndStyles) {
    const url = new URL(href, `https://build.invalid${startPath}`)
    if (url.origin === "https://build.invalid" && url.pathname.startsWith(startPath)) {
      initial.add(url.pathname.slice(startPath.length))
    }
  }
  const install = new Set(
    Array.from(
      read("sw.js")
        .toString()
        .matchAll(/\burl:\s*["']([^"']+)["']/g),
      ([, file]) => file,
    ),
  )
  if (!install.has("index.html")) {
    throw new Error("The service worker install manifest was not found")
  }
  const size = (names) => {
    let raw = 0
    let gzip = 0
    for (const name of names) {
      const bytes = read(name)
      raw += bytes.length
      gzip += gzipSync(bytes).length
    }
    return { files: [...names].toSorted(), raw, gzip }
  }
  return { home: size(initial), install: size(install) }
}

export const verifyPayloadBudgets = (sizes, budgets) => {
  const failures = []
  for (const [payload, limits] of Object.entries(budgets)) {
    for (const [encoding, limit] of Object.entries(limits)) {
      const bytes = sizes[payload][encoding]
      if (bytes > limit) {
        failures.push(`${payload} ${encoding}: ${bytes} bytes exceeds ${limit}`)
      }
    }
  }
  if (failures.length > 0) {
    throw new Error(failures.join("\n"))
  }
}

import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const srcDir = path.dirname(fileURLToPath(import.meta.url))
const arcoEsDir = path.join(srcDir, "../node_modules/@arco-design/web-react/es")
const ARCO_IMPORT = /import\s*\{([^}]*)\}\s*from\s*"@arco-design\/web-react"/g
const ARCO_CLASS = /\barco-([a-z]+)/g
const STYLE_IMPORT =
  /import\s+["'](?:@arco-design\/web-react\/es\/|(?:\.\.\/)+)([^/"']+)\/style\/css(?:\.js)?["']/g

const listSourceFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return listSourceFiles(entryPath)
    }
    return /\.(?:jsx?|css)$/.test(entry.name) && !entry.name.includes(".test.") ? [entryPath] : []
  })

// Styles only needed by lazily loaded chunks live in their own module so they stay out of the
// render-blocking entry CSS. Each module must be imported by the chunk that renders the component.
const DEFERRED_STYLE_OWNERS = {
  "arco-date-picker.js": "components/Article/SearchAndSortBar.jsx",
  "arco-styles-settings.js": "components/Settings/SettingsTabs.jsx",
}
// The entry CSS (src/arco-styles.js, including each component's own dependencies) must not grow
// past this. Measured on Arco's unminified per-component stylesheets; raise it only deliberately.
const ENTRY_CSS_BUDGET_BYTES = 320_000

// Components whose stylesheet is loaded by the given module, including their own dependencies.
const collectLoadedComponents = (entryFile) => {
  const loaded = new Set()
  const visit = (file) => {
    for (const [, component] of readFileSync(file, "utf8").matchAll(STYLE_IMPORT)) {
      if (!loaded.has(component.toLowerCase())) {
        loaded.add(component.toLowerCase())
        visit(path.join(arcoEsDir, component, "style/css.js"))
      }
    }
  }
  visit(path.join(srcDir, entryFile))
  return loaded
}

const stylesheetBytes = (components) => {
  let total = 0
  for (const name of readdirSync(arcoEsDir)) {
    const cssPath = path.join(arcoEsDir, name, "style/index.css")
    if (components.has(name.toLowerCase()) && existsSync(cssPath)) {
      total += statSync(cssPath).size
    }
  }
  return total
}

test("ARCO_STYLES_COVER_EVERY_COMPONENT_USED_BY_NAME_OR_CLASS", () => {
  const arcoComponents = new Set(
    readdirSync(arcoEsDir)
      // Some components (Icon, Portal) ship an empty stylesheet because the base tokens cover them.
      .filter((name) => {
        const stylePath = path.join(arcoEsDir, name, "style/css.js")
        return existsSync(stylePath) && statSync(stylePath).size > 0
      })
      .map((name) => name.toLowerCase()),
  )
  const used = new Set()
  for (const file of listSourceFiles(srcDir)) {
    if (/arco-(?:styles|date-picker)[^/]*\.js$/.test(file)) {
      continue
    }
    const source = readFileSync(file, "utf8")
    for (const [, names] of source.matchAll(ARCO_IMPORT)) {
      for (const name of names.split(",")) {
        used.add(
          name
            .trim()
            .split(/\s+as\s+/, 1)[0]
            .toLowerCase(),
        )
      }
    }
    // Markup and overrides that hard-code Arco class names depend on that component's stylesheet.
    for (const [, name] of source.matchAll(ARCO_CLASS)) {
      used.add(name)
    }
  }

  const loaded = new Set([
    ...collectLoadedComponents("arco-styles.js"),
    ...Object.keys(DEFERRED_STYLE_OWNERS).flatMap((file) => [...collectLoadedComponents(file)]),
  ])
  const missing = [...used].filter((name) => arcoComponents.has(name) && !loaded.has(name))
  assert.deepEqual(missing, [], `Add these Arco components to src/arco-styles.js: ${missing}`)
})

test("ARCO_ENTRY_STYLES_EXCLUDE_DEFERRED_COMPONENTS_AND_STAY_WITHIN_BUDGET", () => {
  const entry = collectLoadedComponents("arco-styles.js")
  const deferred = new Set(
    Object.keys(DEFERRED_STYLE_OWNERS).flatMap((file) => [...collectLoadedComponents(file)]),
  )
  for (const component of ["datepicker", "inputnumber", "slider", "table", "tabs"]) {
    assert.ok(deferred.has(component), `${component} styles must be loaded by a lazy chunk`)
    assert.ok(!entry.has(component), `${component} styles must stay out of the entry CSS`)
  }
  assert.ok(entry.size > 0)
  const entryBytes = stylesheetBytes(entry)
  assert.ok(
    entryBytes <= ENTRY_CSS_BUDGET_BYTES,
    `Entry Arco CSS is ${entryBytes} bytes (budget ${ENTRY_CSS_BUDGET_BYTES}); import heavy component styles from the lazy chunk that uses them`,
  )
})

test("ARCO_DEFERRED_STYLE_MODULES_ARE_IMPORTED_BY_THEIR_LAZY_OWNER", () => {
  for (const [file, owner] of Object.entries(DEFERRED_STYLE_OWNERS)) {
    const source = readFileSync(path.join(srcDir, owner), "utf8")
    assert.match(
      source,
      new RegExp(String.raw`["'](?:@/|\./)${file.replace(/\.js$/, "")}["']`),
      owner,
    )
  }
  assert.doesNotMatch(readFileSync(path.join(srcDir, "main.jsx"), "utf8"), /dist\/css\/arco/)
})

// The minifier keeps only the last of the two when the prefixed one closes the pair, so Chromium
// (which reads only the standard property) loses the blur.
test("the standard backdrop-filter always follows the prefixed one", () => {
  const swapped = listSourceFiles(srcDir)
    .filter((file) => file.endsWith(".css"))
    .filter((file) =>
      /[\s;{]backdrop-filter:[^;]*;\s*-webkit-backdrop-filter:/.test(readFileSync(file, "utf8")),
    )
    .map((file) => path.relative(srcDir, file))
  assert.deepEqual(swapped, [])
})

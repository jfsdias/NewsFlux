import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const read = (file) => readFileSync(path.join(repoRoot, file), "utf8")

test("Home tools are a transient, accessible dialog opened from one button", () => {
  const tools = read("src/components/Home/HomeTools.jsx")
  const essentials = read("src/components/Home/HomeEssentials.jsx")
  const sheet = read("src/components/Home/HomeSheet.jsx")

  assert.match(tools, /aria-expanded=\{open\}/)
  assert.match(tools, /aria-haspopup="dialog"/)
  assert.match(essentials, /const \[toolsOpen, setToolsOpen\] = useState\(false\)/)
  // The dialog traps focus, closes on Escape and gives focus back to the opener.
  assert.match(sheet, /AccessibleModal/)
  for (const source of [tools, essentials, sheet]) {
    assert.doesNotMatch(source, /localStorage|sessionStorage|updateSettings/u)
  }
})

test("Essentials is on by default and persists only its own switch", () => {
  const store = read("src/store/homeEssentialsState.js")
  assert.match(store, /persistentAtom\("home-essentials-enabled", true/)
  assert.match(store, /value !== "0"/)
})

test("Home tools styling keeps 44px targets, opaque content and a 16:9 lead cover", () => {
  const css = read("src/components/Home/HomeEditorial.css")
  const sheetCss = read("src/components/Home/HomeSheet.css")
  const trigger = css.match(/\.home-icon-button,\s*\.home-tools-trigger \{[^}]*\}/u)[0]

  assert.match(trigger, /min-height:\s*44px/)
  assert.match(trigger, /min-width:\s*44px/)
  assert.doesNotMatch(sheetCss, /backdrop-filter|--nf-glass/)
  // The cover keeps the shared 16:9 frame and no text sits over the image.
  assert.doesNotMatch(css, /max-height:\s*24vh/)
  assert.match(read("src/components/Article/ArticleGridCard.css"), /aspect-ratio:\s*16 \/ 9/)
})

test("Home tools copy lives in the English locale only", () => {
  const locale = JSON.parse(read("src/locales/en-US.json"))
  assert.equal(locale.home_page.tools, "Home tools")
})

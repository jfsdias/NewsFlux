// A browser-like page inside Node for component and hook tests: happy-dom for the document, Vite to
// read the app's own JSX, CSS imports and "@/" paths. It has no layout — sizes are zero and nothing
// scrolls — so what depends on geometry stays in the Playwright scenarios.
import { mkdtempSync, rmSync } from "node:fs"
import { createServer as createHttpServer } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import babel from "@rolldown/plugin-babel"
import react, { reactCompilerPreset } from "@vitejs/plugin-react"
import { Window } from "happy-dom"
import { createServer } from "vite"

const root = fileURLToPath(new URL("../../", import.meta.url))

/**
 * React Compiler as in the shipped page: what it remembers between renders is part of what a test
 * sees. The preset leaves out modules loaded for a server, which is how the harness loads them all.
 */
const shippedCompiler = () => {
  const preset = reactCompilerPreset()
  return { ...preset, rolldown: { filter: preset.rolldown.filter } }
}

// Arco's dialogs hold the focus with a CommonJS package that Node hands over as an object. Nothing takes focus in a page
// without layout: their content alone does here.
const plainFocusLock = {
  name: "plain-focus-lock",
  enforce: /** @type {const} */ ("pre"),
  resolveId: (id) => (id === "react-focus-lock" ? "\0focus-lock" : null),
  load: (id) => (id === "\0focus-lock" ? "export default ({ children }) => children" : null),
}

// The app's version is a file that a build writes: here it is always this one, built before or not.
const plainVersion = {
  name: "plain-version",
  enforce: /** @type {const} */ ("pre"),
  resolveId: (id) => (id.endsWith("/src/version-info.json") ? "\0version-info" : null),
  load: (id) =>
    id === "\0version-info"
      ? 'export default { gitDate: "", gitFullHash: "unknown", gitHash: "unknown" }'
      : null,
}

/** The page's globals, before any module of the app or React reads them. */
const installWindow = ({ media }) => {
  const window = new Window({ url: "http://localhost/", width: 420, height: 912 })
  window.matchMedia = (query) => {
    const list = new window.EventTarget()
    return Object.assign(list, { media: query, matches: media[query] === true, onchange: null })
  }
  for (const key of Object.getOwnPropertyNames(window)) {
    if (key in globalThis && !["navigator", "localStorage", "sessionStorage"].includes(key)) {
      continue
    }
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: window[key],
      writable: true,
    })
  }
  globalThis.window = globalThis
  // Node's own classes do not reach happy-dom's listeners.
  for (const key of ["Event", "CustomEvent", "EventTarget"]) {
    globalThis[key] = window[key]
  }
  for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) {
    globalThis[key] = window[key].bind(window)
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  return window
}

/**
 * One page per test file. `load("/src/...")` returns a module of the app; `render(element)` mounts
 * it and returns `{ container, rerender, unmount }`; `act` wraps anything that changes state.
 * `media` lists the media queries that match; `mode: "native"` is the phone apps' build. The interface is in English. Call `close` in `after`.
 */
// eslint-disable-next-line import/prefer-default-export -- the named export is the module API (the knip gate tracks it)
export const createDomHarness = async ({ media = {}, mode = "development" } = {}) => {
  const window = installWindow({ media })
  const [{ act, createElement }, { createRoot }] = await Promise.all([
    import("react"),
    import("react-dom/client"),
  ])
  const hmrServer = createHttpServer()
  // Test files run at the same time: in one shared folder, a file can move the other's cache away.
  const cacheDir = mkdtempSync(path.join(tmpdir(), "newsflux-dom-"))
  const vite = await createServer({
    appType: "custom",
    cacheDir,
    configFile: false,
    logLevel: "error",
    mode,
    optimizeDeps: { entries: [], include: [], noDiscovery: true },
    plugins: [plainFocusLock, plainVersion, react(), babel({ presets: [shippedCompiler()] })],
    resolve: { alias: [{ find: "@", replacement: path.resolve(root, "src") }] },
    root,
    server: { middlewareMode: true, ws: { server: hmrServer } },
    ssr: { noExternal: ["@arco-design/web-react", "react-focus-lock"] },
  })
  const [{ polyglotState }, { default: Polyglot }, { default: phrases }] = await Promise.all([
    vite.ssrLoadModule("/src/hooks/useLanguage.js"),
    import("node-polyglot"),
    vite.ssrLoadModule("/src/locales/en-US.json"),
  ])
  polyglotState.set({ polyglot: new Polyglot({ locale: "en-US", phrases }) })
  const mounted = new Set()

  const render = async (element) => {
    const container = document.createElement("div")
    document.body.append(container)
    const reactRoot = createRoot(container)
    const view = {
      container,
      rerender: (next) => act(async () => reactRoot.render(next)),
      unmount: async () => {
        mounted.delete(view)
        await act(async () => reactRoot.unmount())
        container.remove()
      },
    }
    mounted.add(view)
    await view.rerender(element)
    return view
  }

  return {
    act,
    createElement,
    load: (file) => vite.ssrLoadModule(file),
    render,
    window,
    /** Unmounts what a test left mounted. */
    cleanup: async () => {
      for (const view of mounted) {
        await view.unmount()
      }
    },
    close: async () => {
      for (const view of mounted) {
        await view.unmount()
      }
      await vite.close()
      hmrServer.close()
      rmSync(cacheDir, { recursive: true, force: true })
      await window.happyDOM.close()
    },
  }
}

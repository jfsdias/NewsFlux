import assert from "node:assert/strict"
import { createServer as createHttpServer } from "node:http"
import path from "node:path"
import test, { after } from "node:test"
import { fileURLToPath } from "node:url"

import react from "@vitejs/plugin-react"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

const root = fileURLToPath(new URL("../", import.meta.url))
const hmrServer = createHttpServer()
const vite = await createServer({
  appType: "custom",
  configFile: false,
  plugins: [react()],
  optimizeDeps: { entries: [], include: [], noDiscovery: true },
  resolve: { alias: [{ find: "@", replacement: path.resolve(root, "src") }] },
  ssr: { noExternal: ["@arco-design/web-react"] },
  root,
  server: { middlewareMode: true, ws: { server: hmrServer } },
})
const { default: useSourceOnlyRevision } = await vite.ssrLoadModule(
  "/src/hooks/useSourceOnlyRevision.js",
)
const { default: ResponsiveCover } = await vite.ssrLoadModule(
  "/src/components/Article/ResponsiveCover.jsx",
)
after(async () => {
  await vite.close()
  hmrServer.close()
})

test("responsive cover renders without matchMedia", () => {
  assert.equal(typeof globalThis.matchMedia, "undefined")
  const picture = {
    sources: [
      {
        srcSet: "https://example.test/wide.jpg 1200w",
        media: "(min-width: 1000px)",
        type: "image/jpeg",
      },
    ],
  }
  const markup = renderToStaticMarkup(
    React.createElement(
      ResponsiveCover,
      { picture },
      React.createElement("img", { src: "https://example.test/fallback.jpg", alt: "" }),
    ),
  )
  assert.match(markup, /<picture/)
  assert.match(markup, /media="\(min-width: 1000px\)"/)
  assert.match(markup, /fallback\.jpg/)
})

test("source-only revision renders without browser globals", () => {
  assert.equal(typeof globalThis.matchMedia, "undefined")
  const Probe = () =>
    React.createElement(
      "span",
      null,
      useSourceOnlyRevision([
        { picture: { emptyFallback: true, sources: [{ media: "(min-width: 1000px)" }] } },
      ]),
    )
  assert.match(renderToStaticMarkup(React.createElement(Probe)), /<span>0<\/span>/)
})

import path from "node:path"
import { fileURLToPath } from "node:url"

import babel from "@rolldown/plugin-babel"
import react, { reactCompilerPreset } from "@vitejs/plugin-react"
import { visualizer } from "rollup-plugin-visualizer"
import { defineConfig, loadEnv } from "vite"
import { VitePWA } from "vite-plugin-pwa"

import { createReaderAssetPolicy } from "#scripts/reader-assets.js" // eslint-disable-line import/extensions
import textUnits from "#scripts/text-units.js" // eslint-disable-line import/extensions

import {
  isOfflineImageRequest,
  offlineImageFallbackPlugin,
} from "./src/utils/pwa-offline-image-route.js" // eslint-disable-line import/extensions
import {
  RUNTIME_BUILD_ASSET_CACHE_NAME,
  runtimeBuildAssetCachePlugin,
} from "./src/utils/pwa-runtime-asset-cache.js" // eslint-disable-line import/extensions

const { dirname, resolve } = path
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const BASE_PATH_PATTERN = /^\/(?:[A-Za-z0-9._~-]+\/)*$/

const getBasePath = (value) => {
  const basePath = value?.trim() || "/"
  const segments = basePath.split("/").filter(Boolean)

  if (
    !BASE_PATH_PATTERN.test(basePath) ||
    segments.some((segment) => segment === "." || segment === "..")
  ) {
    throw new Error(
      'VITE_BASE_PATH must be "/" or an absolute path that starts and ends with "/" (for example, "/reactflux/"). Path segments may contain only letters, numbers, ".", "_", "~", and "-".',
    )
  }

  return basePath
}

// The web reader gets its policy from the edge (ops/deploy/article-intel-pilot/Caddyfile). The app has
// no edge, so its page carries the same policy. The iPhone serves the bundle from capacitor://, which
// is named beside 'self'. No remote script is allowed.
const NATIVE_CONTENT_SECURITY_POLICY = [
  "default-src 'self' capacitor:",
  "script-src 'self' capacitor:",
  "style-src 'self' capacitor: 'unsafe-inline' https://cdn.jsdelivr.net",
  "font-src 'self' capacitor: data: https://cdn.jsdelivr.net",
  "img-src 'self' capacitor: https: data: blob:",
  "media-src 'self' capacitor: https: data: blob:",
  "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
  "connect-src 'self' capacitor: https:",
  "worker-src 'self' capacitor: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ")

export default defineConfig(({ mode }) => {
  const native = mode === "native"
  const readerAssets = createReaderAssetPolicy()
  const basePath = native ? "/" : getBasePath(loadEnv(mode, __dirname).VITE_BASE_PATH)

  return {
    base: basePath,
    css: { postcss: { plugins: [textUnits] } },
    plugins: [
      native && {
        name: "bundled-reader",
        transformIndexHtml: {
          order: "pre",
          handler: (html) => ({
            html: html.replace("/src/main.jsx", "/src/platform/Reader.jsx"),
            tags: [
              {
                tag: "meta",
                attrs: {
                  "http-equiv": "Content-Security-Policy",
                  content: NATIVE_CONTENT_SECURITY_POLICY,
                },
                injectTo: "head-prepend",
              },
            ],
          }),
        },
      },
      react(),
      babel({
        presets: [reactCompilerPreset()],
      }),
      !native && readerAssets.plugin,
      VitePWA({
        disable: native,
        registerType: "prompt",
        devOptions: {
          enabled: false,
        },
        manifest: {
          name: "NewsFlux",
          short_name: "NewsFlux",
          description: "A Simple but Powerful RSS Reader for Miniflux",
          // APPROVED (PWA-01A D1): Base-path-aligned manifest identity matching start_url and scope.
          id: basePath,
          start_url: basePath,
          scope: basePath,
          shortcuts: [
            ["Catch up", "catch-up"],
            ["Saved", "starred"],
            ["All", "all"],
          ].map(([name, path]) => ({
            name,
            url: basePath + path,
            icons: [{ src: `${basePath}logo192.png`, sizes: "192x192", type: "image/png" }],
          })),
          share_target: {
            action: `${basePath}subscribe`,
            method: "GET",
            params: { title: "title", text: "text", url: "url" },
          },
          icons: [
            {
              src: "favicon.ico",
              sizes: "64x64 32x32 24x24 16x16",
              type: "image/x-icon",
              purpose: "any",
            },
            {
              src: "logo192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "logo512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any",
            },
            // APPROVED (PWA-01A D3): Mechanically padded maskable icons derived from existing glyph.
            {
              src: "maskable-icon-192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "maskable",
            },
            {
              src: "maskable-icon-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
          // APPROVED (PWA-01A D2): OLED-first standalone launch palette matching index.html dark theme-color.
          theme_color: "#0B0D10",
          background_color: "#0B0D10",
          display: "standalone",
        },
        workbox: {
          cleanupOutdatedCaches: true,
          // Push handlers (push, notificationclick) live in a static classic script, loaded into
          // the generated worker (ADR 0003). generateSW keeps registerType: "prompt" unchanged.
          importScripts: ["push-sw.js"],
          // A new worker waits for the user (see src/utils/pwa-update.js), so there is no skipWaiting.
          // Claiming clients keeps a first install in control of the page without a reload.
          clientsClaim: true,
          // Routes still open before their first visit. Media and highlighting files are
          // cached by the build-asset route when first used.
          globPatterns: [
            "boot-theme.js",
            "reader-assets.json",
            "**/*.html",
            "styles/*.css",
            "assets/*.{js,css}",
          ],
          manifestTransforms: [readerAssets.filter],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/.*\.(?:css|js)$/,
              handler: "CacheFirst",
              options: {
                cacheName: RUNTIME_BUILD_ASSET_CACHE_NAME,
                plugins: [runtimeBuildAssetCachePlugin],
                // Holds files of other builds that a still-open page may ask for; room for about
                // three builds of today's ~70 files.
                expiration: {
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                  maxEntries: 240,
                },
              },
            },
            {
              urlPattern: isOfflineImageRequest,
              handler: "NetworkOnly",
              options: { plugins: [offlineImageFallbackPlugin] },
            },
            {
              urlPattern: /\/fonts\/.*\.woff2$/,
              handler: "CacheFirst",
              options: {
                cacheName: "runtime-fonts",
                expiration: {
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                  maxEntries: 40,
                },
              },
            },
          ],
        },
      }),
      mode === "analyze" &&
        visualizer({
          brotliSize: true,
          filename: "stats.html",
          gzipSize: true,
        }),
    ],
    resolve: {
      alias: {
        ...(native ? { "@capacitor": resolve(__dirname, "native/node_modules/@capacitor") } : {}),
        "@": resolve(__dirname, "./src"),
      },
    },
    server: {
      host: "0.0.0.0",
      port: 3000,
    },
    preview: {
      host: "0.0.0.0",
      port: 3000,
    },
    build: {
      manifest: !native,
      outDir: native ? "native/www" : "build",
      chunkSizeWarningLimit: 600,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: "react",
                test: /[\\/]node_modules[\\/](react|react-dom|react-router)[\\/]/,
              },
            ],
          },
        },
      },
    },
  }
})

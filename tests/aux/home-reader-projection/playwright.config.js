import process from "node:process"

import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: ".",
  testMatch: "publisher.spec.js",
  workers: 1,
  outputDir: "../../../test-results/home-reader-projection",
  use: { baseURL: "http://127.0.0.1:4188", browserName: "chromium" },
  webServer: {
    cwd: process.cwd(),
    command: "node_modules/.bin/vite --host 127.0.0.1 --port 4188 --strictPort",
    url: "http://127.0.0.1:4188/scripts/tests/home-reader-projection.html",
    reuseExistingServer: false,
    timeout: 60_000,
  },
})

import process from "node:process"

import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "../list-cover-e2e",
  testMatch: "**/*.spec.js",
  workers: 1,
  retries: 0,
  use: { baseURL: "http://127.0.0.1:4177", browserName: "chromium" },
  webServer: {
    cwd: process.cwd(),
    command:
      "node src/scripts/version-info.js && pnpm exec vite --host 127.0.0.1 --port 4177 --strictPort",
    url: "http://127.0.0.1:4177/scripts/tests/list-cover-fallback.html",
    reuseExistingServer: false,
    timeout: 60_000,
  },
})

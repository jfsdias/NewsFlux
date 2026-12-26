import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

import { defineConfig } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, "../../..")
process.env.E2E_API_PORT ??= "4700"
process.env.E2E_APP_PORT ??= "4701"
const apiPort = Number(process.env.E2E_API_PORT)
const appPort = Number(process.env.E2E_APP_PORT)
const fixedNow = process.env.E2E_FIXED_NOW ?? "2026-12-20T22:30:00.000Z"
const resultsDir = path.join(repoRoot, "test-results/visual-matrix")
const reportDir = path.join(repoRoot, "playwright-report/visual-matrix")

export default defineConfig({
  testDir: here,
  testMatch: "visual-matrix.spec.js",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 120_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      maxDiffPixels: 0,
    },
  },
  snapshotDir: path.join(resultsDir, "snapshots"),
  snapshotPathTemplate: "{snapshotDir}/{arg}{ext}",
  outputDir: path.join(resultsDir, "artifacts"),
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: reportDir }],
    ["json", { outputFile: path.join(resultsDir, "results.json") }],
  ],
  use: {
    baseURL: `http://localhost:${appPort}`,
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        ...(process.env.NEWSFLUX_CHROME_EXECUTABLE
          ? { launchOptions: { executablePath: process.env.NEWSFLUX_CHROME_EXECUTABLE } }
          : {}),
      },
    },
  ],
  webServer: [
    {
      command: "node e2e/support/start-mock-server.js",
      cwd: repoRoot,
      env: {
        ...process.env,
        E2E_API_PORT: String(apiPort),
        E2E_FIXED_NOW: fixedNow,
      },
      reuseExistingServer: false,
      timeout: 30_000,
      url: `http://127.0.0.1:${apiPort}/v1/version`,
    },
    {
      command: "node e2e/support/start-app-server.js",
      cwd: repoRoot,
      env: {
        ...process.env,
        E2E_API_PORT: String(apiPort),
        E2E_APP_PORT: String(appPort),
        E2E_BUILD_DIR: process.env.E2E_BUILD_DIR ?? path.join(repoRoot, "build"),
      },
      reuseExistingServer: false,
      timeout: 60_000,
      url: `http://localhost:${appPort}/`,
    },
  ],
})

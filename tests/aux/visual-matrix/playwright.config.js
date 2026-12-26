import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

import { defineConfig } from "@playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, "../../..")
// Two lanes side by side. The mock server keeps one account, so each lane has servers of its own; the
// fixtures of a worker read its ports from the environment.
const LANES = 2
const firstPort = Number(process.env.VISUAL_MATRIX_PORT ?? 4700)
const getPorts = (lane) => ({ api: firstPort + lane * 2, app: firstPort + lane * 2 + 1 })
const ports = getPorts(Number(process.env.TEST_PARALLEL_INDEX ?? 0))
process.env.E2E_API_PORT = String(ports.api)
process.env.E2E_APP_PORT = String(ports.app)
const fixedNow = process.env.E2E_FIXED_NOW ?? "2026-12-20T22:30:00.000Z"
const resultsDir = path.join(repoRoot, "test-results/visual-matrix")
const reportDir = path.join(repoRoot, "playwright-report/visual-matrix")

export default defineConfig({
  testDir: here,
  testMatch: "visual-matrix.spec.js",
  workers: LANES,
  fullyParallel: true,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 120_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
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
    baseURL: `http://localhost:${ports.app}`,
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
  webServer: Array.from({ length: LANES }, (_, lane) => getPorts(lane)).flatMap(({ api, app }) => {
    const env = {
      ...process.env,
      E2E_API_PORT: String(api),
      E2E_APP_PORT: String(app),
      E2E_BUILD_DIR: process.env.E2E_BUILD_DIR ?? path.join(repoRoot, "build"),
      E2E_FIXED_NOW: fixedNow,
    }
    const server = { cwd: repoRoot, env, reuseExistingServer: false, timeout: 60_000 }
    return [
      {
        ...server,
        command: "node e2e/support/start-mock-server.js",
        url: `http://127.0.0.1:${api}/v1/version`,
      },
      {
        ...server,
        command: "node e2e/support/start-app-server.js",
        url: `http://localhost:${app}/`,
      },
    ]
  }),
})

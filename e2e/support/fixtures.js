import process from "node:process"

import { test as base } from "@playwright/test"

export { expect } from "@playwright/test"

const MOCK_URL = `http://127.0.0.1:${process.env.E2E_API_PORT ?? 8081}`

const control = async (path) => {
  const response = await fetch(`${MOCK_URL}${path}`)
  return response.json()
}

const seedAuth = ({ server, apiKeyId = null }) => {
  localStorage.setItem(
    "auth",
    JSON.stringify({ server, token: "e2e-token", apiKeyId, username: "", password: "" }),
  )
}

const createMockClient = () => ({
  url: MOCK_URL,
  reset: () => control("/__e2e/reset"),
  fault: (target, kind) => control(`/__e2e/fault?target=${target}&kind=${kind}`),
  mode: (mode) => control(`/__e2e/mode?mode=${mode}`),
  inject: (count = 3, { title, feed, age, starred, status, url } = {}) => {
    const query = new URLSearchParams({ count: String(count) })
    for (const [key, value] of Object.entries({ title, feed, age, starred, status, url })) {
      if (value !== undefined) {
        query.set(key, String(value))
      }
    }
    return control(`/__e2e/inject?${query}`)
  },
  state: async () => {
    const body = await control("/__e2e/state")
    return body.state
  },
  readIds: async () => {
    const body = await control("/__e2e/state")
    return body.state.read
  },
  requests: async () => {
    const body = await control("/__e2e/state")
    return body.state.hits
  },
  mutations: async () => {
    const body = await control("/__e2e/state")
    return body.state.mutations
  },
  json: async (path) => {
    const response = await fetch(`${MOCK_URL}${path}`)
    return response.json()
  },
})

export const test = base.extend({
  // Home shows each story once, so Essentials takes the newest stories out of Highlights and Recent.
  // Specs that assert Home cards by position run with Essentials off; specs about Essentials (or
  // about how Home sections share stories) opt in with `test.use({ essentials: true })`.
  essentials: [false, { option: true }],

  // eslint-disable-next-line no-empty-pattern
  mock: async ({}, use) => {
    const client = createMockClient()
    await client.reset()
    await use(client)
    await client.reset()
  },

  openApp: async ({ browser, baseURL, essentials, mock }, use) => {
    const contexts = []

    const open = async ({
      path = "/",
      width = 884,
      height = 1104,
      touch = false,
      authenticated = true,
      serviceWorkers = "block",
      deviceScaleFactor = 2,
      storageState,
      settings,
      provisionedApiKey = false,
    } = {}) => {
      const context = await browser.newContext({
        baseURL,
        viewport: { width, height },
        deviceScaleFactor,
        hasTouch: touch,
        isMobile: touch && width < 1000,
        colorScheme: "dark",
        serviceWorkers,
        storageState,
      })
      contexts.push(context)
      await context.addInitScript((shown) => {
        if (localStorage.getItem("home-essentials-enabled") === null) {
          localStorage.setItem("home-essentials-enabled", shown ? "1" : "0")
        }
      }, essentials)
      if (authenticated) {
        await context.addInitScript(seedAuth, {
          server: mock.url,
          apiKeyId: provisionedApiKey ? 9 : null,
        })
      }
      // DIAGNOSTIC ONLY (debug/react-185): count consecutive React commits that leave
      // Sync/InputContinuous/Default work pending, the condition React 19.3 counts as nested
      // updates before it throws #185 at 50.
      await context.addInitScript(() => {
        const stats = { commits: 0, chain: 0, maxChain: 0 }
        globalThis.__r185 = stats
        globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
          supportsFiber: true,
          isDisabled: false,
          renderers: new Map(),
          inject: () => 1,
          checkDCE: () => {},
          onScheduleFiberRoot: () => {},
          onCommitFiberUnmount: () => {},
          onPostCommitFiberRoot: () => {},
          onCommitFiberRoot: (_id, root) => {
            stats.commits++
            // React decides after flushing sync passive effects; look once that has happened.
            queueMicrotask(() => {
              if (root.pendingLanes & 42) {
                stats.chain++
                stats.maxChain = Math.max(stats.maxChain, stats.chain)
              } else {
                stats.chain = 0
              }
            })
          },
        }
      })
      if (settings) {
        await context.addInitScript((value) => {
          localStorage.setItem("settings", JSON.stringify(value))
        }, settings)
      }
      const page = await context.newPage()
      // DIAGNOSTIC ONLY (debug/react-185): optional CPU throttling to widen timing races.
      if (process.env.R185_CPU_THROTTLE) {
        const cdp = await context.newCDPSession(page)
        await cdp.send("Emulation.setCPUThrottlingRate", {
          rate: Number(process.env.R185_CPU_THROTTLE),
        })
      }
      const errors = []
      page.on("pageerror", (error) => {
        errors.push(error.message)
        // DIAGNOSTIC ONLY (debug/react-185).
        console.log(`[R185-PAGEERROR ${Date.now()}] ${error.message}\n${error.stack}`)
      })
      page.on("console", (message) => {
        const text = message.text()
        if (
          text.includes("[R185-DIAG]") ||
          text.includes("[R185-TRACE]") ||
          /Maximum update depth|185|nested update|setState/i.test(text)
        ) {
          console.log(`[R185-CONSOLE ${Date.now()} ${message.type()}] ${text}`)
        }
      })
      if (path) {
        await page.goto(path)
      }
      return { context, page, errors }
    }

    await use(open)
    await Promise.all(contexts.map((context) => context.close()))
  },
})

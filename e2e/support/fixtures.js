import process from "node:process"

import { expect, test as base } from "@playwright/test"

import { lateEveningTimeZone } from "./app.js"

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

// The test server sends the live site's security headers. What they block fails in silence for the
// reader (a photo or a video that never comes), so it fails the scenario by name.
const watchSecurityPolicy = async (context) => {
  const blocked = []
  await context.exposeBinding("__e2ePolicyBlocked", (_source, violation) => {
    blocked.push(violation)
  })
  await context.addInitScript(() => {
    // A video player inside a frame has a policy of its own.
    if (globalThis !== globalThis.top) {
      return
    }
    globalThis.addEventListener("securitypolicyviolation", (event) => {
      globalThis.__e2ePolicyBlocked(`${event.effectiveDirective} blocked ${event.blockedURI}`)
    })
  })
  return blocked
}

const createMockClient = () => ({
  url: MOCK_URL,
  reset: () => control("/__e2e/reset"),
  fault: (target, kind) => control(`/__e2e/fault?target=${target}&kind=${kind}`),
  mode: (mode) => control(`/__e2e/mode?mode=${mode}`),
  // Replaces the synthetic account with a named dataset ("morning") until the next reset.
  dataset: (name) => control(`/__e2e/dataset?name=${name}`),
  // The Discover headlines stand-in: "ok", "stale", "empty" or "error".
  discover: (mode) => control(`/__e2e/discover?mode=${mode}`),
  // The story ranker stand-in's profile list: "ok" or "hosted-unavailable".
  storyProfiles: (mode) => control(`/__e2e/storyprofiles?mode=${mode}`),
  // Scripts the pairs the near-duplicates stand-in answers: "9101:9102:0.93,9101:9103:0.9" or "clear".
  nearDupPairs: (pairs) => control(`/__e2e/nearduppairs?pairs=${encodeURIComponent(pairs)}`),
  // Every POST /api/story-candidates/v1/near-duplicates call the stand-in received ({ entries, ids, apiKey }).
  nearDupRequests: async () => {
    const body = await control("/__e2e/state")
    return body.state.nearDupRequests
  },
  // Scripts the scores the affinity stand-in answers: "8001:0.93,8002:0.6" or "clear".
  affinityScores: (scores) => control(`/__e2e/affinityscores?scores=${encodeURIComponent(scores)}`),
  // Every POST /api/story-candidates/v1/affinity call the stand-in received ({ candidates,
  // candidateIds, history, apiKey, prominence }).
  affinityRequests: async () => {
    const body = await control("/__e2e/state")
    return body.state.affinityRequests
  },
  // The triage-review stand-in: "ok" (answers verdicts) or "unavailable" (available:false).
  triageReview: (mode) => control(`/__e2e/triage-review?mode=${mode}`),
  // Every POST /api/story-candidates/v1/triage-review call the stand-in received.
  triageReviewRequests: async () => {
    const body = await control("/__e2e/state")
    return body.state.triageReviewRequests
  },
  // Scripts POST /api/story-candidates/v1/same-story mode and optional data/delayMs.
  sameStory: ({ mode = "off", data = null, delayMs = 0 } = {}) => {
    const query = new URLSearchParams({ mode, delayMs: String(delayMs) })
    if (data !== null) {
      query.set("data", JSON.stringify(data))
    }
    return control(`/__e2e/samestory?${query}`)
  },
  sameStoryRequests: async () => {
    const body = await control("/__e2e/state")
    return body.state.sameStoryRequests
  },
  // Every POST /api/story-candidates/v1/rank body the stand-in received ({ profile, entries }).
  storyRankRequests: async () => {
    const body = await control("/__e2e/state")
    return body.state.storyRankRequests
  },
  discoverRequests: async () => {
    const body = await control("/__e2e/state")
    return body.state.discoverRequests
  },
  // What Miniflux's feed discovery answers for Follow: "one", "many", "none" or "error".
  follow: (mode) => control(`/__e2e/follow?mode=${mode}`),
  followState: async () => {
    const body = await control("/__e2e/state")
    return { discoveries: body.state.followDiscoveries, posts: body.state.feedPosts }
  },
  // What POST /v1/feeds/{id}/entries/import answers: "ok", "refused" (400) or "error" (500).
  saveLink: (mode) => control(`/__e2e/savelink?mode=${mode}`),
  // What GET /v1/entries/{id}/fetch-content answers: "ok", "fail" (500) or "empty" (no text).
  fetchContent: (mode) => control(`/__e2e/fetchcontent?mode=${mode}`),
  // Marks an address as removed before (tombstoned): the import answers 400 for it.
  tombstone: (url) => control(`/__e2e/tombstone?url=${encodeURIComponent(url)}`),
  // Every saved-link import the stand-in received ({ feedId, payload }).
  importPosts: async () => {
    const body = await control("/__e2e/state")
    return body.state.importPosts
  },
  inject: (count = 3, { title, feed, age, starred, status, url } = {}) => {
    const query = new URLSearchParams({ count: String(count) })
    for (const [key, value] of Object.entries({ title, feed, age, starred, status, url })) {
      if (value !== undefined) {
        query.set(key, String(value))
      }
    }
    return control(`/__e2e/inject?${query}`)
  },
  // Puts a feed into a health state: "error" (with `message` and `count`), "paused", "stale" or
  // "ok". `refresh` decides what a later refresh does to an error: "clear" (default) or "keep".
  seedFeed: (id, { state, message, count, refresh }) => {
    const query = new URLSearchParams({ id: String(id), state })
    for (const [key, value] of Object.entries({ message, count, refresh })) {
      if (value !== undefined) {
        query.set(key, String(value))
      }
    }
    return control(`/__e2e/feed?${query}`)
  },
  renameFeed: (id, title) =>
    control(`/__e2e/rename?${new URLSearchParams({ id: String(id), title })}`),
  feedUpdates: async () => {
    const body = await control("/__e2e/state")
    return body.state.feedUpdates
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
  // Reads every story, as another device would, except those `keep` says to leave.
  markRead: async (keep = () => false) => {
    const response = await fetch(`${MOCK_URL}/v1/entries?limit=500`)
    const { entries } = await response.json()
    const ids = entries.filter((entry) => !keep(entry)).map(({ id }) => id)
    await fetch(`${MOCK_URL}/v1/entries`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entry_ids: ids, status: "read" }),
    })
  },
})

// A scenario can end while the app still asks for something: a route that was reading that answer
// would fail a scenario that has already passed. A context or page the scenario closed itself may
// refuse, and has nothing left to do.
const closeApp = async (context) => {
  await Promise.allSettled(
    [context, ...context.pages()].map((owner) => owner.unrouteAll({ behavior: "ignoreErrors" })),
  )
  await context.close()
}

export const test = base.extend({
  // Home shows each story once, so Essentials takes the newest stories out of Highlights and Recent.
  // Specs that assert Home cards by position run with Essentials off; specs about Essentials (or
  // about how Home sections share stories) opt in with `test.use({ essentials: true })`.
  essentials: [false, { option: true }],
  // The immersive reader's first-run coach mark is a modal; specs that are not about it start with
  // it already seen. Specs about the coach mark opt in with `test.use({ readerCoach: true })`.
  readerCoach: [false, { option: true }],
  // The quick tour (a non-modal card on touch screens, once per device) would sit over the list in
  // every touch spec; specs start with it already seen, and the tour's own spec opts in with
  // `test.use({ appTour: true })`.
  appTour: [false, { option: true }],

  // eslint-disable-next-line no-empty-pattern
  mock: async ({}, use) => {
    const client = createMockClient()
    await client.reset()
    await use(client)
    await client.reset()
  },

  openApp: async ({ appTour, browser, baseURL, essentials, mock, readerCoach }, use) => {
    const contexts = []
    const blockedByPolicy = []

    const open = async ({
      path = "/",
      width = 884,
      height = 1104,
      touch = false,
      // The screen behind the window; defaults to the viewport. A Split View window passes the
      // whole screen (the window is a part of it).
      screen,
      // A device's user agent (the iPhone Duo's, for the synthetic fold); defaults to the browser's.
      userAgent,
      // It is always late evening in the app under test: lists are cut into day sections, and right
      // after midnight a boundary between the newest stories moves every row below it.
      timezoneId = lateEveningTimeZone(),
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
        // Scenarios assert English copy: pin the browser locale, so the interface language
        // never depends on the runner's own locale (the stored setting is pinned too, below,
        // whenever the scenario passes settings).
        locale: "en-US",
        timezoneId,
        ...(screen ? { screen } : {}),
        ...(userAgent ? { userAgent } : {}),
        deviceScaleFactor,
        hasTouch: touch,
        isMobile: touch && width < 1000,
        colorScheme: "dark",
        serviceWorkers,
        storageState,
      })
      contexts.push(context)
      const blocked = await watchSecurityPolicy(context)
      blockedByPolicy.push(blocked)
      await context.addInitScript((shown) => {
        if (localStorage.getItem("home-essentials-enabled") === null) {
          localStorage.setItem("home-essentials-enabled", shown ? "1" : "0")
        }
      }, essentials)
      await context.addInitScript((shown) => {
        if (!shown && localStorage.getItem("reader-coach-seen") === null) {
          localStorage.setItem("reader-coach-seen", "1")
        }
      }, readerCoach)
      await context.addInitScript((shown) => {
        if (!shown && localStorage.getItem("app-tour-seen") === null) {
          localStorage.setItem("app-tour-seen", "1")
        }
      }, appTour)
      if (authenticated) {
        await context.addInitScript(seedAuth, {
          server: mock.url,
          apiKeyId: provisionedApiKey ? 9 : null,
        })
      }
      // Pin the interface language to en-US underneath the scenario's own settings (a scenario
      // can still override it). The seed marks the language as chosen (languageChosen: true) so
      // the stored en-US survives the device-language decode on any runner locale. Only write
      // "settings" when the scenario passes some: scenarios that seed their own via a later init
      // script do so only while "settings" is still unset, and the pinned browser locale above
      // already makes the app default to en-US.
      if (settings) {
        await context.addInitScript((value) => {
          localStorage.setItem(
            "settings",
            JSON.stringify({
              language: "en-US",
              languageChosen: true,
              articleListLayoutChosen: true,
              ...value,
            }),
          )
        }, settings)
      }
      const page = await context.newPage()
      const errors = []
      page.on("pageerror", (error) => errors.push(error.message))
      if (path) {
        await page.goto(path)
      }
      return { context, page, errors, blocked }
    }

    await use(open)
    await Promise.all(contexts.map((context) => closeApp(context)))
    expect(blockedByPolicy.flat(), "blocked by the security policy of the live site").toEqual([])
  },
})

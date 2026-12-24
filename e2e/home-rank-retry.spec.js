import process from "node:process"

import { expect, test } from "./support/fixtures.js"

/*
 * HOME-RANK-RETRY — a phone drops the connections of an app left in the background, so the ranking
 * request of Home can end without an answer. Home then asks again for the same list, without waiting
 * for new headlines. A build without VITE_STORY_CANDIDATE_RANKING=1 never asks.
 */

test.use({ essentials: true })

const RANKING_BUILD = process.env.VITE_STORY_CANDIDATE_RANKING === "1"

test("HOME-RANK-RETRY-1: Home asks for the ranking again after a lost request", async ({
  openApp,
}) => {
  const { context, page, errors } = await openApp({
    path: null,
    width: 420,
    height: 912,
    touch: true,
    provisionedApiKey: true,
    settings: { markReadBy: "manually", themeMode: "dark" },
  })
  // The first request is lost on the way; later ones reach the stand-in.
  let requests = 0
  await context.route("**/api/story-candidates/v1/rank", async (route) => {
    requests += 1
    await (requests === 1 ? route.abort("connectionreset") : route.continue())
  })
  await page.goto("/")
  await expect(page.locator("li.home-essentials-item").first()).toBeVisible()

  if (!RANKING_BUILD) {
    expect(requests).toBe(0)
    return
  }
  await expect.poll(() => requests).toBe(1)
  await expect.poll(() => requests).toBe(2)
  expect(errors).toEqual([])
})

import { bodyText, cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

// The id the mock gave the imported story of one address (the import posts record feed and payload).
const savedEntryId = async (mock, url) => {
  const { entries } = await mock.json("/v1/entries?starred=true&limit=500")
  const entry = entries.find((candidate) => candidate.url === url)
  if (!entry) {
    throw new Error(`no saved entry for ${url}`)
  }
  return entry.id
}

test.describe("F13 PWA", () => {
  test("F13-1: the service worker controls the page and the shell opens offline", async ({
    openApp,
  }) => {
    const { context, page } = await openApp({
      path: "/",
      width: 402,
      height: 874,
      touch: true,
      serviceWorkers: "allow",
      deviceScaleFactor: 3,
    })
    await expect(page.getByText("Highlights").first()).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {
        timeout: 20_000,
      })
      .toBe(true)
    // Going offline before the runtime asset cache holds every asset the page loaded is a different
    // scenario (the app shows its "reconnect to its current version" recovery dialog), so wait.
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const loaded = performance
              .getEntriesByType("resource")
              .map((entry) => entry.name)
              .filter((url) => /\/assets\/.*\.(?:css|js)$/.test(url))
            const cached = await Promise.all(loaded.map((url) => caches.match(url)))
            return loaded.length > 0 && cached.every(Boolean)
          }),
        { timeout: 20_000 },
      )
      .toBe(true)

    await context.setOffline(true)
    await page.reload({ waitUntil: "domcontentloaded" })

    // Offline the shell loads but, by design, content is not cached: the version gate is shown.
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible()
  })
})

test.describe("F14 Fold and unfold", () => {
  test("F14-1: resizing 475 to 704 to 475 keeps the article and keeps an open menu inside the viewport", async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/all/entry/20", width: 475, height: 687, touch: true })
    await page.getByRole("button", { name: "More actions", exact: true }).tap()
    // Compact windows open the grouped More sheet (a bottom-anchored dialog); wider ones a popup menu.
    const menu = page
      .locator("[role=menu], .arco-dropdown, .arco-trigger-popup, .reader-action-sheet")
      .first()
    await expect(menu).toBeVisible()

    const insideViewport = () =>
      page.evaluate(() => {
        const popup = [
          ...document.querySelectorAll(
            "[role=menu], .arco-dropdown, .arco-trigger-popup, .reader-action-sheet",
          ),
        ].find((element) => element.getBoundingClientRect().width > 0)
        const box = popup?.getBoundingClientRect()
        return (
          Boolean(box) &&
          box.left >= -1 &&
          box.right <= innerWidth + 1 &&
          box.top >= -1 &&
          box.bottom <= innerHeight + 1
        )
      })

    await expect.poll(insideViewport).toBe(true)
    await page.setViewportSize({ width: 704, height: 869 })
    await expect(page).toHaveURL(/\/all\/entry\/20$/)
    await expect.poll(insideViewport).toBe(true)
    await page.setViewportSize({ width: 475, height: 687 })
    await expect(page).toHaveURL(/\/all\/entry\/20$/)
    await expect.poll(insideViewport).toBe(true)
  })
})

test.describe("F15 Deep links and reopening", () => {
  test("F15-1: direct links open an article and a category list", async ({ openApp }) => {
    const { page } = await openApp({ path: "/feed/3/entry/30" })
    await expect(page.getByText("Notícia 30").first()).toBeVisible()

    await page.goto("/category/2")

    await expect(cards(page).first()).toBeVisible()
  })

  test("F15-2: missing entries and unknown routes show localized recovery without raw errors", async ({
    mock,
    openApp,
  }) => {
    const { page } = await openApp({ path: "/all/entry/999999" })
    await expect(page.getByText("This story is no longer available.")).toBeVisible()
    await expect(page).toHaveURL(/\/all$/)
    expect(await bodyText(page)).not.toMatch(/Cannot read properties|TypeError/)

    await page.goto("/does-not-exist")

    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Back to Home" })).toBeVisible()
    expect(await bodyText(page)).not.toMatch(/Unexpected Application Error|TypeError|Error:/)

    let submissions = 0
    page.on("request", (request) => {
      if (
        (request.method() === "POST" &&
          /\/v1\/(discover|feeds)$/.test(new URL(request.url()).pathname)) ||
        new URL(request.url()).hostname === "shared.example"
      ) {
        submissions += 1
      }
    })
    await page.goto("/subscribe?text=Read%20https://shared.example/rss.")
    // With an address, /subscribe opens the choice sheet, not "Add source" directly.
    const sheet = page.getByRole("dialog", { name: "Shared page" })
    await expect(sheet).toBeVisible()
    await expect(sheet.locator(".shared-link-host")).toHaveText("shared.example")
    await expect(page).toHaveURL(/\/$/)
    // "Follow source" is today's path: the Add source dialog opens with the address filled.
    await sheet.getByRole("button", { name: "Follow source" }).click()
    const dialog = page.getByRole("dialog", { name: "Add source" })
    await expect(dialog.getByPlaceholder("Enter a site or feed address")).toHaveValue(
      "https://shared.example/rss",
    )
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(sheet).toBeHidden()
    await page.getByTestId("medium-nav-sources").click()
    await page.getByRole("button", { name: "Add source", exact: true }).click()
    await expect(dialog.getByPlaceholder("Enter a site or feed address")).toHaveValue("")
    expect(submissions).toBe(0)
    await page.goto("/subscribe?url=ftp://invalid.example")
    await expect(dialog.getByPlaceholder("Enter a site or feed address")).toHaveValue("")
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()

    // Save: the holder is created paused in the first folder, then the import, then the text.
    await page.goto("/subscribe?url=https%3A%2F%2Fshared.example%2Farticle&title=Shared%20article")
    await expect(sheet).toBeVisible()
    await expect(sheet.locator(".shared-link-title")).toHaveText("Shared article")
    await expect(sheet.locator(".shared-link-host")).toHaveText("shared.example")
    await sheet.getByRole("button", { name: "Save", exact: true }).click()
    const savedMessage = page.locator(".arco-notification").filter({ hasText: "Saved" })
    await expect(savedMessage).toBeVisible()
    const importPayloads = async () => {
      const posts = await mock.importPosts()
      return posts.map(({ payload }) => payload)
    }
    await expect.poll(importPayloads).toEqual([
      {
        url: "https://shared.example/article",
        title: "Shared article",
        status: "unread",
        starred: true,
      },
    ])
    const followState = await mock.followState()
    const feedPosts = followState.posts
    // The holder goes in the reader's first folder, the first one in the sorted folder list.
    const allCategories = await mock.json("/v1/categories")
    const firstFolder = [...allCategories].toSorted((left, right) =>
      left.title.localeCompare(right.title),
    )[0]
    expect(feedPosts).toEqual([
      {
        feed_url: "https://raw.githubusercontent.com/jfsdias/NewsFlux/main/public/saved-links.xml",
        category_id: firstFolder.id,
        disabled: true,
      },
    ])
    const allFeeds = await mock.json("/v1/feeds")
    const holder = allFeeds.find((feed) => feed.disabled === true)
    expect(holder.title).toBe("Saved links")
    expect(holder.feed_url).toBe(feedPosts[0].feed_url)
    const entryId = await savedEntryId(mock, "https://shared.example/article")
    expect(await mock.requests()).toContain(
      `GET /v1/entries/${entryId}/fetch-content?update_content=true`,
    )
    // "Open" opens the story in the Saved list.
    await savedMessage.getByRole("button", { name: "Open", exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/starred/entry/${entryId}$`))
    await expect(page.getByText("Shared article").first()).toBeVisible()

    // Already saved: the message says so, the holder is not created again, nothing is re-starred.
    await page.goto(`/subscribe?url=${encodeURIComponent("https://shared.example/article")}`)
    await expect(sheet).toBeVisible()
    await sheet.getByRole("button", { name: "Save", exact: true }).click()
    await expect(
      page.locator(".arco-notification").filter({ hasText: "Already saved" }),
    ).toBeVisible()
    const secondSaves = await mock.importPosts()
    expect(secondSaves.length).toBe(2)
    const secondFollowState = await mock.followState()
    expect(secondFollowState.posts.length).toBe(1)
    // Opening the story may mark it read; no star mutation happens, it is starred already.
    const allMutations = await mock.mutations()
    const starMutations = allMutations.filter((mutation) => mutation.status === undefined)
    expect(starMutations).toEqual([])

    // The text did not come: it stays saved, and the message says so.
    await mock.fetchContent("empty")
    await page.goto(`/subscribe?url=${encodeURIComponent("https://shared.example/other")}`)
    await expect(sheet).toBeVisible()
    await sheet.getByRole("button", { name: "Save", exact: true }).click()
    await expect(
      page.locator(".arco-notification").filter({ hasText: "Saved without its text" }),
    ).toBeVisible()
    const thirdSaves = await mock.importPosts()
    expect(thirdSaves.length).toBe(3)
    await mock.fetchContent("ok")

    // Removed before (400): the sheet stays and says so in place, with no Try again.
    await mock.saveLink("refused")
    await page.goto(`/subscribe?url=${encodeURIComponent("https://shared.example/third")}`)
    await expect(sheet).toBeVisible()
    await sheet.getByRole("button", { name: "Save", exact: true }).click()
    await expect(sheet.getByRole("alert")).toContainText("removed before")
    await expect(sheet.getByRole("button", { name: "Try again" })).toHaveCount(0)
    await expect(sheet).toBeVisible()

    // Refused outright (500): the sheet stays, keeps the address, says what happened, and
    // Try again saves once the server answers again.
    await mock.saveLink("error")
    // Another share arrives over the sheet, without a reload, as it does in the phone apps: it
    // starts clean, with nothing of the page before.
    await page.evaluate(() => {
      history.pushState(null, "", "/subscribe?url=https%3A%2F%2Fshared.example%2Ffourth")
      dispatchEvent(new PopStateEvent("popstate"))
    })
    await expect(sheet.locator(".shared-link-url")).toHaveText("https://shared.example/fourth")
    await expect(sheet.getByRole("alert")).toHaveCount(0)
    await sheet.getByRole("button", { name: "Save", exact: true }).click()
    await expect(sheet.getByRole("alert")).toContainText("Could not save it")
    await expect(sheet.locator(".shared-link-url")).toHaveText("https://shared.example/fourth")
    await mock.saveLink("ok")
    await sheet.getByRole("button", { name: "Try again" }).click()
    await expect(page.locator(".arco-notification").filter({ hasText: "Saved" })).toBeVisible()
    await expect(sheet).toBeHidden()
    // Every import attempt is recorded, the refused and the errored ones included.
    const allSaves = await mock.importPosts()
    expect(allSaves.length).toBe(6)
    expect(allSaves.at(-1).payload.url).toBe("https://shared.example/fourth")

    // /settings is a link to the Settings dialog, over Home.
    await page.goto("/settings")
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0)
  })

  test("F15-3: reopening the app with saved storage keeps the session and the route", async ({
    openApp,
    mock,
  }) => {
    const { context, page } = await openApp({ path: "/all/entry/20" })
    await expect(page.getByText("Notícia 20").first()).toBeVisible()
    const storageState = await context.storageState()

    const reopened = await openApp({
      path: "/all/entry/20",
      authenticated: false,
      storageState,
    })

    await expect(reopened.page).not.toHaveURL(/\/login$/)
    await expect(reopened.page.getByText("Notícia 20").first()).toBeVisible()

    // The installed app on opening: a story saved from a notification while it was closed becomes
    // a saved story, and the icon carries the unread total once the setting is on.
    await reopened.context.addInitScript(() => {
      const badges = []
      globalThis.__badges = badges
      Object.defineProperty(navigator, "standalone", { configurable: true, value: true })
      navigator.setAppBadge = async (count) => void badges.push(count)
      navigator.clearAppBadge = async () => void badges.push(0)
      globalThis.Notification.requestPermission = async () => "granted"
    })
    await reopened.page.evaluate(async () => {
      const cache = await caches.open("newsflux-notification-saves")
      await cache.put("/__notification-saves/entry/5", new Response(""))
    })
    await reopened.page.goto("/settings")
    await expect(reopened.page.getByText("1 story saved")).toBeVisible()
    const saved = async () => {
      const entry = await mock.json("/v1/entries/5")
      return entry.starred
    }
    await expect.poll(saved).toBe(true)
    expect(
      await reopened.page.evaluate(async () => {
        const cache = await caches.open("newsflux-notification-saves")
        const keys = await cache.keys()
        return keys.map(({ url }) => new URL(url).pathname)
      }),
    ).toEqual(["/__notification-saves/language"])

    await reopened.page.locator('[data-settings-tab-key="general"]').click()
    const badge = reopened.page.getByRole("switch", { name: "Unread count on the app icon" })
    await expect(badge).not.toBeChecked()
    // Off: the icon is cleared once on start and never gets a number.
    expect(await reopened.page.evaluate(() => globalThis.__badges)).toEqual([0])
    await badge.click()
    await expect(badge).toBeChecked()
    await expect
      .poll(() => reopened.page.evaluate(() => globalThis.__badges.at(-1) ?? 0))
      .toBeGreaterThan(0)
    await badge.click()
    await expect.poll(() => reopened.page.evaluate(() => globalThis.__badges.at(-1))).toBe(0)
  })

  test("F15-4: an invalid successful response shows a safe retry path without becoming a 404", async ({
    openApp,
    mock,
  }) => {
    await mock.fault("entry", "emptyobject")
    const { page } = await openApp({ path: "/all", settings: { markReadBy: "view" } })
    await expect(cards(page).first()).toBeVisible()
    const consoleErrors = []
    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text())
      }
    })
    await page.goto("/all/entry/5")
    await expect(page.getByRole("alert")).toContainText(
      "The server returned an unexpected response.",
    )
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Back to list" })).toBeVisible()
    await expect(page).toHaveURL(/\/all\/entry\/5$/)
    expect(await bodyText(page)).not.toMatch(/Cannot read properties|TypeError|emptyobject/)

    // Opening the story may mark it read; no star mutation happens, it is starred already.
    const allMutations = await mock.mutations()
    const starMutations = allMutations.filter((mutation) => mutation.status === undefined)
    expect(starMutations).toEqual([])
    await mock.fault("entry", "ok")
    await page.getByRole("button", { name: "Retry" }).click()
    await expect(page.getByText("Notícia 5").first()).toBeVisible()

    const expectedRetryMutation = { entryIds: [5], outcome: "applied", status: "read" }
    await expect.poll(() => mock.mutations()).toEqual([expectedRetryMutation])
    const mutationsAfterRetry = await mock.mutations()
    for (const [id, malformedField] of [
      [10, "missingstatus"],
      [11, "missingstarred"],
    ]) {
      await mock.fault("entry", malformedField)
      await page.goto(`/all/entry/${id}`)
      await expect(page.getByRole("alert")).toContainText(
        "The server returned an unexpected response.",
      )
      await expect(page).toHaveURL(new RegExp(`/all/entry/${id}$`))
      expect(await mock.mutations()).toEqual(mutationsAfterRetry)
    }
    await mock.fault("entry", "ok")

    await mock.fault("entry", "403")
    await page.goto("/all/entry/6")
    await expect(page.getByRole("alert")).toContainText(
      "You do not have permission to view this story.",
    )
    await expect(page).toHaveURL(/\/all\/entry\/6$/)
    expect(await mock.mutations()).toEqual(mutationsAfterRetry)

    await mock.fault("entry", "secret500")
    await page.goto("/all/entry/9")
    await expect(page.getByRole("alert")).toContainText(
      "The server could not load this story. Please try again.",
    )
    expect(await bodyText(page)).not.toMatch(/synthetic-secret|password@|mock\.invalid/)
    expect(consoleErrors.join("\n")).not.toMatch(/synthetic-secret|password@|mock\.invalid/)

    await mock.fault("entry", "429")
    await page.goto("/all/entry/7")
    await expect(page.getByRole("alert")).toContainText(
      "The server is temporarily limiting requests. Please try again shortly.",
    )
    await mock.fault("entry", "ok")
    await page.getByRole("button", { name: "Retry" }).click()
    await expect(page.getByText("Notícia 7").first()).toBeVisible()

    await page.route(`${mock.url}/v1/entries/8`, (route) => route.abort())
    await page.goto("/all/entry/8")
    await expect(page.getByRole("alert")).toContainText(
      "Could not connect to the server. Check your connection and try again.",
    )
    await page.unroute(`${mock.url}/v1/entries/8`)
    await page.getByRole("button", { name: "Retry" }).click()
    await expect(page.getByText("Notícia 8").first()).toBeVisible()
  })
})

test.describe("F16 Long feed", () => {
  test("F16-1: scrolling to the end loads the next page and reaches the last entry", async ({
    openApp,
  }) => {
    const { page } = await openApp({ path: "/all" })
    await expect(cards(page).first()).toBeVisible()
    const seen = new Set()

    await expect
      .poll(
        async () => {
          await page.evaluate(() => {
            let element = document.querySelector("a.article-entry")
            while (element && element !== document.body) {
              const { overflowY } = getComputedStyle(element)
              if (
                element.scrollHeight > element.clientHeight + 20 &&
                /(auto|scroll)/.test(overflowY)
              ) {
                element.scrollTop = element.scrollHeight
                break
              }
              element = element.parentElement
            }
          })
          for (const id of await entryIds(page)) {
            seen.add(id)
          }
          return seen.has(150)
        },
        { timeout: 40_000, intervals: [250] },
      )
      .toBe(true)
  })
})

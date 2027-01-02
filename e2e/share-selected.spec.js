import { fakeBridgeCalls, fakeBridgeQueue, installFakeBridge } from "./support/fake-bridge.js"
import { expect, test } from "./support/fixtures.js"
import { savedHoldsAll } from "./support/saved-list.js"

/*
 * SHARE-SELECTED — several stories go to another app at once, through the system share sheet.
 * NewsFlux sends nothing itself: the sheet, or the clipboard, is where its part ends.
 */

const AIR = { width: 420, height: 912, touch: true }
const DUO_OPEN = { width: 951, height: 669, touch: true }
const FOLD_BAND = { from: 460, to: 491 }

// The share sheet of the phone: keeps what it was given, and ends as the scenario says.
const installSheet = (page, outcome) =>
  page.evaluate((errorName) => {
    globalThis.shared = []
    globalThis.copied = []
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value:
        errorName === "none"
          ? undefined
          : async (data) => {
              globalThis.shared.push(data)
              if (errorName) {
                throw new DOMException("Sheet", errorName)
              }
            },
    })
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => globalThis.copied.push(text) },
    })
  }, outcome)

const shared = (page) => page.evaluate(() => globalThis.shared)
const copied = (page) => page.evaluate(() => globalThis.copied)
const bar = (page) => page.locator(".article-selection-controls").filter({ visible: true })
const rows = (page) => page.locator(".article-entry-shell-selection-mode > a")
const cardActions = (page, index = 0) =>
  page.getByRole("button", { name: /^(?:Card actions|More actions for )/ }).nth(index)

const LABELS = {
  "en-US": {
    options: "More list options",
    select: "Select",
    bar: ["Cancel", "Share", "Mark as read", "Set type"],
  },
  "pt-BR": {
    options: "Mais opções da lista",
    select: "Selecionar",
    bar: ["Cancelar", "Enviar", "Marcar como lida", "Definir tipo"],
  },
}

const openSelection = async (
  openApp,
  { path = "/all", plain = false, language = "en-US", settings, sheet = "", ...device },
) => {
  const labels = LABELS[language]
  const app = await openApp({
    path: plain ? null : path,
    ...device,
    settings: { markReadBy: "manually", showStatus: "all", language, ...settings },
  })
  const { page } = app
  // The plain editorial list: Saved, served the stories of All.
  if (plain) {
    await savedHoldsAll(app.context)
    await page.goto("/starred")
  }
  await expect(page.locator("[data-entry-id]").first()).toBeVisible()
  await installSheet(page, sheet)
  const inRail = page.getByRole("button", { name: labels.select, exact: true })
  if (await inRail.count()) {
    await inRail.click()
  } else {
    await page.getByRole("button", { name: labels.options }).click()
    await page.getByRole("menuitem", { name: labels.select, exact: true }).click()
    // The menu that started the selection is gone before anything else is opened.
    await expect(page.locator(".list-options-menu")).toBeHidden()
  }
  await expect(rows(page).first()).toBeVisible()
  return app
}

// Read in the app, by the position of the row: what the text must say, and in which order.
const storyAt = (page, index) =>
  rows(page)
    .nth(index)
    .evaluate((row) => ({
      id: Number(row.dataset.entryId),
      title: row.querySelector(".article-entry-title").textContent.trim(),
    }))

// The same, by the position of the card, outside the selection mode.
const cardAt = (page, index) =>
  page
    .locator("[data-entry-id]")
    .nth(index)
    .evaluate((row) => ({ id: Number(row.dataset.entryId) }))

const linkOf = async (mock, id) => {
  const { url } = await mock.json(`/v1/entries/${id}`)
  return url
}

test("SHARE-SELECTED-1-420: the stories tapped go to the share sheet in the order of the list, read ones too", async ({
  mock,
  openApp,
}) => {
  await mock.inject(1, { title: "Already read", age: 0, status: "read" })
  const { context, errors, page } = await openSelection(openApp, AIR)

  // A tap anywhere on the row selects it and never opens the story.
  await rows(page).nth(2).tap()
  await rows(page).nth(0).tap()
  await rows(page).nth(1).tap()
  await expect(bar(page).getByText("3 selected")).toBeVisible()
  await expect(page).toHaveURL(/\/all$/)
  await rows(page).nth(1).tap()
  await expect(bar(page).getByText("2 selected")).toBeVisible()

  const first = await storyAt(page, 0)
  const last = await storyAt(page, 2)
  expect(first.title).toContain("Already read")
  await bar(page).getByRole("button", { name: "Share", exact: true }).tap()
  await expect
    .poll(() => shared(page))
    .toEqual([
      {
        title: "2 stories",
        text: `${first.title}\n${await linkOf(mock, first.id)}\n\n${last.title}\n${await linkOf(mock, last.id)}`,
      },
    ])
  expect(await copied(page)).toEqual([])
  expect(await mock.mutations()).toEqual([])

  // The selection is still there for the next step, which acts on the unread story only.
  await expect(bar(page).getByText("2 selected")).toBeVisible()
  await bar(page).getByRole("button", { name: "Mark as read", exact: true }).tap()
  await expect
    .poll(() => mock.mutations())
    .toEqual([{ entryIds: [last.id], status: "read", outcome: "applied" }])
  await expect(bar(page)).toHaveCount(0)

  // With a phone behind it, the selection also offers "Listen": the selected stories go to the
  // player's queue in the order of the list, and the bar's title opens the queue's sheet, where
  // the story being read is marked and another one can be removed.
  await installFakeBridge(context)
  await page.reload()
  await expect(page.locator("[data-entry-id]").first()).toBeVisible()
  const selectButton = page.getByRole("button", { name: "Select", exact: true })
  if (await selectButton.count()) {
    await selectButton.click()
  } else {
    await page.getByRole("button", { name: "More list options" }).click()
    await page.getByRole("menuitem", { name: "Select", exact: true }).click()
  }
  await expect(rows(page).first()).toBeVisible()
  const selected = [await storyAt(page, 0), await storyAt(page, 1)]
  await rows(page).nth(0).tap()
  await rows(page).nth(1).tap()
  await bar(page).getByRole("button", { name: "Listen", exact: true }).tap()
  await expect(page.getByTestId("listen-bar")).toBeVisible()
  await expect(page.getByText("1 of 2")).toBeVisible()
  const calls = await fakeBridgeCalls(page)
  const addCalls = calls.filter(([method]) => method === "speechAdd")
  expect(addCalls.map(([, ids]) => ids)).toEqual([[selected[0].id], [selected[1].id]])
  // Like "Mark as read", a successful Listen ends the selection mode.
  await expect(bar(page)).toHaveCount(0)
  // Reading began, so the bar is the answer: no passing message.
  await expect(page.getByText("Added to listening")).toHaveCount(0)

  const queueSheet = page.getByTestId("listen-queue")
  // Closed by the keyboard, the sheet gives the focus back to the title that opened it.
  await page.getByTestId("listen-bar-title").press("Enter")
  await expect(queueSheet).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(queueSheet).toHaveCount(0)
  await expect(page.getByTestId("listen-bar-title")).toBeFocused()

  await page.getByTestId("listen-bar-title").tap()
  await expect(queueSheet).toBeVisible()
  await expect(queueSheet.locator(".listen-queue-row")).toHaveCount(2)
  await expect(queueSheet.locator(".listen-queue-row--current")).toHaveCount(1)
  await expect(queueSheet.locator(".listen-queue-row--current")).toContainText(selected[0].title)
  await expect(queueSheet.getByText("Now playing")).toBeVisible()

  // A tap on the story being read opens that story, like the title of the bar with one story,
  // and closes the sheet; a tap on another row only goes on to it.
  await queueSheet.getByTestId(`listen-queue-row-${selected[0].id}`).tap()
  await expect(page).toHaveURL(new RegExp(`/entry/${selected[0].id}`))
  await expect(queueSheet).toHaveCount(0)
  await page.goBack()
  await expect(page.getByTestId("listen-bar")).toBeVisible()
  await page.getByTestId("listen-bar-title").tap()
  await expect(queueSheet.locator(".listen-queue-row")).toHaveCount(2)

  await queueSheet.getByTestId(`listen-queue-remove-${selected[1].id}`).tap()
  await expect.poll(() => fakeBridgeCalls(page)).toContainEqual(["speechRemove", selected[1].id])
  await expect(queueSheet.locator(".listen-queue-row")).toHaveCount(1)
  const remaining = await fakeBridgeQueue(page)
  expect(remaining.map(({ entryId, title }) => ({ entryId, title }))).toEqual([
    { entryId: selected[0].id, title: selected[0].title },
  ])
  expect(remaining[0].source.length).toBeGreaterThan(0)

  // The sheet does not come back by itself: with the sheet open, the phone stops the player (the
  // last story ended, the lock screen); the reader learns it at the next remove, which asks the
  // state, and the bar and the sheet go. A queue started again later: the bar is there, the
  // sheet is not.
  await page.keyboard.press("Escape")
  await expect(queueSheet).toHaveCount(0)
  // One story is left, so the title is its link now: the focus goes there.
  await expect(page.locator(".listen-bar__title")).toBeFocused()
  const added = await cardAt(page, 2)
  await cardActions(page, 2).tap()
  await page.getByRole("menuitem", { name: "Add to listening" }).tap()
  await expect(page.getByTestId("listen-bar")).toBeVisible()
  await page.getByTestId("listen-bar-title").tap()
  await expect(queueSheet.locator(".listen-queue-row")).toHaveCount(2)
  await page.evaluate(() => globalThis.__fakeBridge.plugin.speechStop())
  await queueSheet.getByTestId(`listen-queue-remove-${added.id}`).tap()
  await expect(page.getByTestId("listen-bar")).toHaveCount(0)
  await expect(page.getByTestId("listen-queue")).toHaveCount(0)
  await cardActions(page, 3).tap()
  await page.getByRole("menuitem", { name: "Add to listening" }).tap()
  await expect(page.getByTestId("listen-bar")).toBeVisible()
  await expect(page.getByTestId("listen-queue")).toHaveCount(0)
  expect(errors).toEqual([])
})

test("SHARE-SELECTED-2-420: a closed sheet changes nothing; without a sheet the links are copied", async ({
  openApp,
}) => {
  const closed = await openSelection(openApp, { ...AIR, sheet: "AbortError" })
  await rows(closed.page).nth(0).tap()
  await rows(closed.page).nth(1).tap()
  await bar(closed.page).getByRole("button", { name: "Share", exact: true }).tap()
  await expect.poll(() => shared(closed.page)).toHaveLength(1)
  await expect(bar(closed.page).getByText("2 selected")).toBeVisible()
  await expect(closed.page.getByText("Links copied")).toHaveCount(0)
  expect(await copied(closed.page)).toEqual([])
  expect(closed.errors).toEqual([])

  // The sheet refuses to open: what it was given goes to the clipboard, and the reader is told.
  const refused = await openSelection(openApp, { ...AIR, sheet: "NotAllowedError" })
  await rows(refused.page).nth(0).tap()
  await rows(refused.page).nth(1).tap()
  await bar(refused.page).getByRole("button", { name: "Share", exact: true }).tap()
  await expect(refused.page.getByText("Links copied")).toBeVisible()
  const [given] = await shared(refused.page)
  expect(await copied(refused.page)).toEqual([given.text])

  // No sheet at all: the button says what it does.
  const none = await openSelection(openApp, { ...AIR, sheet: "none" })
  await rows(none.page).nth(0).tap()
  await expect(bar(none.page).getByRole("button", { name: "Share", exact: true })).toHaveCount(0)
  await bar(none.page).getByRole("button", { name: "Copy links", exact: true }).tap()
  await expect(none.page.getByText("Links copied")).toBeVisible()
  expect(await copied(none.page)).toHaveLength(1)
  expect(none.errors).toEqual([])
})

test("SHARE-SELECTED-3-951: stories already read can be sent from their list, and one story goes as a link", async ({
  mock,
  openApp,
}) => {
  await mock.inject(2, { title: "Read before", age: 0, status: "read" })
  // Without the menus of the rows, which must not take the checkboxes with them.
  const settings = { enableContextMenu: false }
  const { errors, page } = await openSelection(openApp, { path: "/history", settings, ...DUO_OPEN })
  await expect(page.locator("input[data-bulk-entry-checkbox]").first()).toBeEnabled()
  await rows(page)
    .first()
    .locator("xpath=..")
    .tap({ position: { x: 8, y: 6 } })
  await expect(bar(page).getByText("1 selected")).toBeVisible()
  await expect(bar(page).getByRole("button", { name: "Mark as read", exact: true })).toBeDisabled()
  const story = await storyAt(page, 0)
  await bar(page).getByRole("button", { name: "Share", exact: true }).tap()
  await expect
    .poll(() => shared(page))
    .toEqual([{ title: story.title, url: await linkOf(mock, story.id) }])
  // A read story gets a type too.
  await bar(page).getByTestId("selection-set-kind").tap()
  await page.getByTestId("story-kind-sponsored").tap()
  await expect(
    page.locator(`[data-testid="not-news-badge"][data-entry-id="${story.id}"]`),
  ).toBeVisible()
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

for (const device of [AIR, { width: 416, height: 657, touch: true, language: "pt-BR" }, DUO_OPEN]) {
  test(`SHARE-SELECTED-4-${device.width}: every button of the selection answers in 44px, inside the window and off the fold`, async ({
    openApp,
  }) => {
    const { page } = await openSelection(openApp, device)
    await rows(page).nth(0).tap()
    const boxes = await bar(page)
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const { x, y, width, height } = button.getBoundingClientRect()
          return { name: button.ariaLabel || button.textContent.trim(), x, y, width, height }
        }),
      )
    expect(boxes.map(({ name }) => name)).toEqual(LABELS[device.language ?? "en-US"].bar)
    for (const { name, x, width, height } of boxes) {
      expect(Math.min(width, height), name).toBeGreaterThanOrEqual(44)
      expect(x, name).toBeGreaterThanOrEqual(0)
      expect(x + width, name).toBeLessThanOrEqual(device.width)
      if (device.width === DUO_OPEN.width) {
        expect(x + width <= FOLD_BAND.from || x >= FOLD_BAND.to, `${name} is off the fold`).toBe(
          true,
        )
      }
    }
    const lines = new Set(boxes.map(({ y }) => Math.round(y))).size
    expect(lines).toBe(device.width === DUO_OPEN.width ? 1 : 2)
  })
}

test("SHARE-SELECTED-5-420: while selecting a story is no link, and holding it opens its menu without selecting it", async ({
  openApp,
}) => {
  // With this setting the row is a link to the source, which the phone app opens by itself.
  const { page } = await openSelection(openApp, {
    ...AIR,
    settings: { openSourceOnCardClick: true },
  })
  // Not the first story: the header stands on its photo.
  const row = rows(page).nth(1)
  await expect(row).not.toHaveAttribute("href")
  await row.tap()
  await expect(bar(page).getByText("1 selected")).toBeVisible()
  // The strip above the checkbox belongs to the row as well.
  const strip = { position: { x: 8, y: 6 } }
  await row.locator("xpath=..").tap(strip)
  await expect(bar(page).getByText("0 selected")).toBeVisible()
  await row.locator("xpath=..").tap(strip)
  await expect(bar(page).getByText("1 selected")).toBeVisible()
  expect(page.context().pages()).toHaveLength(1)

  const held = rows(page).nth(2)
  const box = await held.boundingBox()
  const finger = {
    clientX: box.x + 60,
    clientY: box.y + 30,
    isPrimary: true,
    pointerId: 1,
    pointerType: "touch",
  }
  await held.dispatchEvent("pointerdown", finger)
  const menu = page.locator(".mobile-action-menu").filter({ visible: true })
  await expect(menu).toBeVisible()
  await held.dispatchEvent("pointerup", finger)
  await held.dispatchEvent("click")
  await expect(menu).toBeVisible()
  await expect(bar(page).getByText("1 selected")).toBeVisible()
})

test("SHARE-SELECTED-6-1440: the menu of a row opens beside the pointer while selecting", async ({
  openApp,
}) => {
  const { errors, page } = await openSelection(openApp, { width: 1440, height: 900, plain: true })
  // The story under the pointer shows the tint of the selection, not a fill of its own.
  const chosen = rows(page).first()
  await expect(chosen).toHaveClass(/grid-card-wrapper/)
  await chosen.click()
  await expect(chosen).toHaveCSS("background-image", "none")
  await expect(chosen).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  // Beside the story, on the strip of a row whose menu was never open.
  const shell = rows(page).nth(1).locator("xpath=..")
  const box = await shell.boundingBox()
  await shell.click({ button: "right", position: { x: 10, y: 10 } })
  const menu = page.locator(".mobile-action-menu").filter({ visible: true })
  await expect(menu).toBeVisible()
  // The menu is drawn a moment before it is put at its place.
  await expect
    .poll(async () => {
      const place = await menu.boundingBox()
      return Math.max(Math.abs(place.x - box.x), Math.abs(place.y - box.y))
    })
    .toBeLessThan(80)
  expect(errors).toEqual([])
})

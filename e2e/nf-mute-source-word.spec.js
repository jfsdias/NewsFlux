import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * NF-MUTE: mute a source, a word, or a word in one source for a while.
 *
 * Muted articles are hidden in the client only: the scenario asserts that the mock records no
 * mutation (nothing is marked read) and that the device-local store holds the mute.
 */

const FOLD = { width: 416, height: 657, touch: true }
const AIR = { width: 420, height: 912, touch: true }
const DUO_OPEN = { width: 951, height: 669, touch: true }
const DESKTOP = { width: 1440, height: 900 }
const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const MENU_ITEM = "Mute source or word…"
const HEADLINE = "Zeppelin sighting over the bay"
const LONG_NAME =
  "Alpha Tech, the weekly journal of extraordinarily long publication names and of the people who write them"
const NOTICE = /^\d+ (?:story|stories) hidden by mutes$/

const storedMutes = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("mutes-v1")))
const hasEntry = async (page, id) => {
  const ids = await entryIds(page)
  return ids.includes(id)
}
const firstEntryId = async (page) => {
  const ids = await entryIds(page)
  return ids[0]
}

const openWordDialog = async (page) => {
  await cards(page).first().click({ button: "right" })
  await page.getByRole("menuitem", { name: MENU_ITEM }).click()
  const dialog = page.getByRole("dialog", { name: /^Mute / })
  await dialog.getByText("Just a word", { exact: true }).click()
  return dialog
}

test.describe("NF-MUTE mute a source or a word", () => {
  test("NF-MUTE-1: a source mute hides it for 7 days, never marks read and can be undone", async ({
    openApp,
    mock,
  }) => {
    const { page } = await openApp({ path: "/all", ...DESKTOP })
    await expect(cards(page).first()).toBeVisible()
    const before = await entryIds(page)

    await cards(page).first().click({ button: "right" })
    await page.getByRole("menuitem", { name: MENU_ITEM }).click()
    const dialog = page.getByRole("dialog", { name: /^Mute / })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("radio", { name: "7 days" })).toBeChecked()
    await dialog.getByRole("button", { name: "Mute source" }).click()
    await expect(dialog).toBeHidden()

    // Hidden here, with an honest indicator; the server is untouched.
    await expect(page.getByRole("status").filter({ hasText: NOTICE })).toBeVisible()
    await expect.poll(() => hasEntry(page, before[0])).toBe(false)
    expect(await mock.mutations()).toEqual([])
    const [stored] = await storedMutes(page)
    expect(stored).toMatchObject({ kind: "source" })
    expect(stored.expiresAt - stored.createdAt).toBe(WEEK_MS)

    // Tap the indicator to see what hid them and undo it.
    await page.getByRole("button", { name: "View or undo" }).click()
    const hiddenDialog = page.getByRole("dialog", { name: "Hidden by mutes" })
    await expect(hiddenDialog).toBeVisible()
    await expect(hiddenDialog.getByText("7 days left")).toBeVisible()
    await hiddenDialog.getByRole("button", { name: /^Unmute / }).click()
    await expect(hiddenDialog.getByText("No active mutes.")).toBeVisible()
    await hiddenDialog.getByRole("button", { name: /^Close/ }).click()

    await expect(page.getByRole("status").filter({ hasText: NOTICE })).toHaveCount(0)
    await expect.poll(() => firstEntryId(page)).toBe(before[0])
    expect(await storedMutes(page)).toEqual([])
    expect(await mock.mutations()).toEqual([])
  })

  test("NF-MUTE-2: a word mute matches whole words and an expired mute is cleaned up", async ({
    openApp,
    mock,
  }) => {
    await mock.inject(2, { title: "Zeppelin sighting over the bay" })
    const { context, page } = await openApp({ path: "/all", ...DESKTOP })
    await expect(page.getByText("Zeppelin sighting over the bay").first()).toBeVisible()

    const now = Date.now()
    await context.addInitScript(
      ({ at }) => {
        // "zepp" is not a whole word of any title; the expired mute would hide every article.
        localStorage.setItem(
          "mutes-v1",
          JSON.stringify([
            { id: "w1", kind: "word", term: "zeppelin", createdAt: at, expiresAt: at + 86_400_000 },
            { id: "w2", kind: "word", term: "zepp", createdAt: at, expiresAt: null },
            { id: "w3", kind: "word", term: "titulo", createdAt: at - 1000, expiresAt: at - 1 },
          ]),
        )
      },
      { at: now },
    )
    await page.reload()

    await expect(cards(page).first()).toBeVisible()
    await expect(page.getByText("Zeppelin sighting over the bay")).toHaveCount(0)
    await expect(
      page.getByRole("status").filter({ hasText: "2 stories hidden by mutes" }),
    ).toBeVisible()
    await expect
      .poll(async () => {
        const mutes = await storedMutes(page)
        return mutes.map(({ term }) => term)
      })
      .toEqual(["zeppelin", "zepp"])
    expect(await mock.mutations()).toEqual([])
  })

  test("NF-MUTE-3-416: a word in one source shows what it would hide, then hides it there only", async ({
    openApp,
    mock,
  }) => {
    await mock.inject(4, { title: HEADLINE, feed: 1 })
    await mock.inject(1, { title: `${HEADLINE}, elsewhere`, feed: 2 })
    const { page } = await openApp({ path: "/feed/1", ...FOLD })
    await expect(cards(page).first()).toHaveAccessibleName(new RegExp(HEADLINE))
    const dialog = await openWordDialog(page)
    const confirm = dialog.getByRole("button", { name: "Mute word" })
    await expect(confirm).toBeDisabled()

    // Whole words only, and the preview says so before anything is muted.
    const input = dialog.getByRole("textbox", { name: "Word or phrase" })
    const status = dialog.getByRole("status")
    await input.fill("zepp")
    await expect(status).toHaveText(/^None of \d+ recent stories has it\./)
    await input.fill("Zeppelin")
    await expect(status).toHaveText(/^Would hide 4 of \d+ recent stories$/)
    await expect(dialog.getByRole("listitem")).toHaveText([HEADLINE, HEADLINE, HEADLINE])
    // Enter puts the keyboard away; muting stays a tap of its own.
    await input.press("Enter")
    await expect(input).not.toBeFocused()
    expect(await storedMutes(page)).toBeNull()

    await confirm.tap()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole("status").filter({ hasText: "4 stories hidden" })).toBeVisible()
    await expect(page.getByText(HEADLINE)).toHaveCount(0)
    const [stored] = await storedMutes(page)
    expect(stored).toMatchObject({ kind: "source-word", term: "zeppelin", feedId: 1 })
    expect(stored.expiresAt - stored.createdAt).toBe(WEEK_MS)

    // The same word in another source stays, on the list that has both.
    await page.goto("/all")
    await expect(page.getByText(`${HEADLINE}, elsewhere`).first()).toBeVisible()
    await expect(page.getByText(HEADLINE, { exact: true })).toHaveCount(0)

    await page.getByRole("button", { name: "View or undo" }).tap()
    await page.getByRole("button", { name: /^Unmute zeppelin in / }).tap()
    expect(await storedMutes(page)).toEqual([])
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Close/ })
      .tap()
    await expect(page.getByText(HEADLINE, { exact: true }).first()).toBeVisible()

    // All sources: the same word hides the other source's story too, and the sentence says so.
    await page.goto("/feed/1")
    await expect(cards(page).first()).toBeVisible()
    const everywhere = await openWordDialog(page)
    await everywhere.getByText("All sources", { exact: true }).tap()
    await everywhere.getByRole("textbox", { name: "Word or phrase" }).fill("Zeppelin")
    await expect(everywhere.getByRole("status")).toHaveText(/^Would hide 5 of \d+ recent stories$/)
    await expect(
      everywhere.getByText("Stories with the word or phrase are hidden from every source"),
    ).toBeVisible()
    await expect(everywhere.getByText(/from this source/u)).toHaveCount(0)
    await everywhere.getByRole("button", { name: "Mute word" }).tap()
    await expect(everywhere).toBeHidden()
    const [wide] = await storedMutes(page)
    expect(wide).toMatchObject({ kind: "word", term: "zeppelin" })
    expect(wide).not.toHaveProperty("feedId")
    await page.goto("/all")
    await expect(page.getByText(`${HEADLINE}, elsewhere`)).toHaveCount(0)
    await expect(page.getByText(HEADLINE, { exact: true })).toHaveCount(0)
    expect(await mock.mutations()).toEqual([])
  })

  test("NF-MUTE-4-420: with no preview the word can be muted all the same", async ({ openApp }) => {
    const { page } = await openApp({ path: "/feed/1", ...AIR })
    await expect(cards(page).first()).toBeVisible()
    await page.route(/\/v1\/feeds\/1\/entries\?.*limit=50\b/, (route) =>
      route.fulfill({ status: 500, json: { error_message: "down" } }),
    )
    const dialog = await openWordDialog(page)
    await dialog.getByRole("textbox", { name: "Word or phrase" }).fill("zeppelin")
    await expect(dialog.getByRole("status")).toHaveText(
      "The preview is not available right now. You can still mute.",
    )
    await dialog.getByRole("button", { name: "Mute word" }).tap()
    await expect(dialog).toBeHidden()
    const [stored] = await storedMutes(page)
    expect(stored).toMatchObject({ kind: "source-word", term: "zeppelin", feedId: 1 })
  })

  test("NF-MUTE-5-951: Settings mutes a word in the chosen source, or in all", async ({
    openApp,
    mock,
  }) => {
    await mock.renameFeed(1, LONG_NAME)
    await mock.inject(2, { title: HEADLINE, feed: 1 })
    await mock.inject(1, { title: HEADLINE, feed: 2 })
    const { page } = await openApp({ path: "/all", ...DUO_OPEN })
    await page.getByTestId("medium-navigation-rail").getByRole("button", { name: "Settings" }).tap()
    const settings = page.getByRole("dialog")
    await settings.getByRole("tab", { name: "Reading & gestures", exact: true }).tap()
    const input = settings.getByRole("textbox", { name: "Word or phrase" })
    await input.fill("zeppelin")
    const preview = settings.locator(".mute-preview").getByRole("status")
    await expect(preview).toHaveText(/^Would hide 3 of \d+ recent stories$/)

    await settings.getByRole("combobox", { name: "Mute in" }).tap()
    await page.getByRole("option", { name: LONG_NAME }).tap()
    await expect(preview).toHaveText(/^Would hide 2 of \d+ recent stories$/)
    // The name of the source is whole, inside its field.
    const name = settings.locator(".mute-add-form__source .arco-select-view-value")
    await expect(name).toHaveText(LONG_NAME)
    const spill = await name.evaluate((node) => {
      const field = node.closest(".arco-select-view").getBoundingClientRect()
      const text = document.createRange()
      text.selectNodeContents(node)
      const box = text.getBoundingClientRect()
      return {
        cut: node.scrollWidth > node.clientWidth,
        above: box.top < field.top,
        below: box.bottom > field.bottom,
      }
    })
    expect(spill).toEqual({ cut: false, above: false, below: false })

    await settings.getByRole("button", { name: "Mute", exact: true }).tap()
    const active = settings.getByRole("list", { name: "Active mutes" })
    await expect(active.getByText(`zeppelin in ${LONG_NAME}`)).toBeVisible()
    await expect(active.getByText("Word in one source · 7 days left")).toBeVisible()
    expect(await storedMutes(page)).toHaveLength(1)
    expect(await mock.mutations()).toEqual([])

    // A word for all sources is a plain word mute: Settings lists it as a Word.
    await settings.getByRole("combobox", { name: "Mute in" }).tap()
    await page.getByRole("option", { name: "All sources" }).tap()
    await input.fill("comet")
    await settings.getByRole("button", { name: "Mute", exact: true }).tap()
    await expect(active.locator('[data-mute-kind="word"]')).toContainText("comet")
    await expect(active.locator('[data-mute-kind="word"]')).toContainText("Word · 7 days left")
    expect(await storedMutes(page)).toHaveLength(2)
  })

  test("NF-MUTE-6-416: a long name and long headlines keep the title and the buttons in view", async ({
    openApp,
    mock,
  }) => {
    await mock.renameFeed(1, LONG_NAME)
    await mock.inject(3, { title: `${HEADLINE}, `.repeat(6), feed: 1 })
    const { page } = await openApp({ path: "/feed/1", ...FOLD })
    await expect(cards(page).first()).toHaveAccessibleName(new RegExp(HEADLINE))
    const dialog = await openWordDialog(page)
    await dialog.getByRole("textbox", { name: "Word or phrase" }).fill("zeppelin")
    await expect(dialog.getByRole("status")).toHaveText(/^Would hide 3 of /)
    await expect
      .poll(() =>
        page.locator(".mute-dialog").evaluate((modal) => {
          const box = (selector) => modal.querySelector(selector).getBoundingClientRect()
          const header = box(".arco-modal-header")
          const title = box(".arco-modal-title")
          const content = modal.querySelector(".arco-modal-content")
          const button = box(".arco-btn-primary")
          return {
            titleInHeader: title.top >= header.top && title.bottom <= header.bottom,
            topInView: header.top >= 0,
            buttonInView: button.bottom <= innerHeight,
            buttonInDialog: button.bottom <= modal.getBoundingClientRect().bottom,
            onlyTheMiddleScrolls: content.scrollHeight > content.clientHeight,
          }
        }),
      )
      .toEqual({
        titleInHeader: true,
        topInView: true,
        buttonInView: true,
        buttonInDialog: true,
        onlyTheMiddleScrolls: true,
      })
  })
})

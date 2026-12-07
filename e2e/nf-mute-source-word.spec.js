import { cards, entryIds } from "./support/app.js"
import { expect, test } from "./support/fixtures.js"

/*
 * NF-MUTE: mute a source or a word for a while.
 *
 * Muted articles are hidden in the client only: the scenario asserts that the mock records no
 * mutation (nothing is marked read) and that the device-local store holds the mute.
 */

const DESKTOP = { width: 1440, height: 900 }
const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const NOTICE = /^\d+ articles? hidden by mutes$/

const storedMutes = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("mutes-v1")))
const hasEntry = async (page, id) => {
  const ids = await entryIds(page)
  return ids.includes(id)
}
const firstEntryId = async (page) => {
  const ids = await entryIds(page)
  return ids[0]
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
    await page.getByRole("menuitem", { name: "Mute this source…" }).click()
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
      page.getByRole("status").filter({ hasText: "2 articles hidden by mutes" }),
    ).toBeVisible()
    await expect
      .poll(async () => {
        const mutes = await storedMutes(page)
        return mutes.map(({ term }) => term)
      })
      .toEqual(["zeppelin", "zepp"])
    expect(await mock.mutations()).toEqual([])
  })
})

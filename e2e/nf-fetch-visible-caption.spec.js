import { expect, test } from "./support/fixtures.js"

// The classic reader (Settings › Appearance › Immersive reader off): this spec covers its bars;
// the immersive rail is covered by e2e/immersive-reader.spec.js.

// The reader's More sheet, and the source's "Always get full text" switch inside it.
const openMore = async (page) => {
  await page
    .getByTestId("reader-action-bar")
    .getByRole("button", { name: "More actions", exact: true })
    .click()
  return page.getByRole("dialog", { name: "More", exact: true })
}
const sourceToggle = (sheet) => sheet.locator('[data-action="full_text_source"]')
const refuse = (route) => route.fulfill({ status: 500, json: { error_message: "down" } })

test("NF-FETCH-1: visible figure caption preserves editorial line breaks", async ({
  openApp,
  mock,
}) => {
  const { page, context, errors } = await openApp({
    path: null,
    settings: { markReadBy: "manually" },
  })
  const entry = await mock.json("/v1/entries/1")
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwC" +
    "AAAAC0lEQVR42mP8/x8AAwMCAO+a1ioAAAAASUVORK5CYII="
  const body = [
    "<p>Article lead.</p>",
    `<figure><img alt="Synthetic image" src="${image}">`,
    "<figcaption>First caption line<br>Second caption line</figcaption></figure>",
    "<p>Article conclusion.</p>",
  ].join("")
  await context.route(`${mock.url}/v1/entries/1`, (route) =>
    route.fulfill({ json: { ...entry, content: body } }),
  )
  await page.goto("/all/entry/1")
  await expect(page.getByText("Article lead.", { exact: true })).toBeVisible()
  const caption = page.locator(".article-content figure figcaption")
  await expect(caption).toHaveCount(1)
  await expect(caption).toContainText("First caption line")
  await expect(caption).toContainText("Second caption line")
  await expect(caption.locator("br")).toHaveCount(1)
  await expect(page.getByText("Article conclusion.", { exact: true })).toBeVisible()
  expect(await mock.mutations()).toEqual([])
  expect(errors).toEqual([])
})

test("NF-FETCH-2: fetched full content saved in Miniflux replaces the teaser for the reader", async ({
  openApp,
  mock,
}) => {
  const { page, context, errors } = await openApp({
    path: null,
    width: 466,
    height: 678,
    touch: true,
    settings: { markReadBy: "manually", updateContentOnFetch: true, immersiveReader: false },
  })
  const fullBody = "<h2>Synthetic full section</h2><p>Synthetic full article body.</p>"
  const fetchQueries = []
  await context.route(`${mock.url}/v1/entries/3/fetch-content*`, (route) => {
    fetchQueries.push(new URL(route.request().url()).search)
    return route.fulfill({ json: { content: fullBody, reading_time: 7 } })
  })
  await page.goto("/all/entry/3")
  const article = page.locator(".article-content")
  await expect(article.getByText("Subtítulo", { exact: true })).toBeVisible()
  const bar = page.getByTestId("reader-action-bar")

  await test.step("fetching shows the full article and asks Miniflux to save it", async () => {
    await bar.getByRole("button", { name: "More actions", exact: true }).click()
    const sheet = page.getByRole("dialog", { name: "More", exact: true })
    await sheet.getByRole("button", { name: "Get full text" }).click()
    await expect(article.getByText("Synthetic full article body.", { exact: true })).toBeVisible()
    await expect(article.getByText("Subtítulo", { exact: true })).toHaveCount(0)
    expect(fetchQueries).toEqual(["?update_content=true"])
  })

  await test.step("reopening the article shows the saved full content, not the teaser", async () => {
    await bar.getByRole("button", { name: "Next story" }).click()
    await expect(page).not.toHaveURL(/\/all\/entry\/3$/)
    await bar.getByRole("button", { name: "Previous story" }).click()
    await expect(page).toHaveURL(/\/all\/entry\/3$/)
    await expect(article.getByText("Synthetic full article body.", { exact: true })).toBeVisible()
    await expect(article.getByText("Subtítulo", { exact: true })).toHaveCount(0)
  })

  await test.step("always get full text from this source: a checkbox in More, refused then kept", async () => {
    const entry = await mock.json("/v1/entries/3")
    const feedId = entry.feed.id
    let sheet = await openMore(page)
    await expect(sourceToggle(sheet)).toHaveAttribute("role", "menuitemcheckbox")
    await expect(sourceToggle(sheet)).toHaveAttribute("aria-checked", "false")
    await expect(sourceToggle(sheet)).toContainText("Always get full text from this source")
    await expect(sourceToggle(sheet)).toContainText("Off")

    // The server refuses the change: the switch stays off and the usual message says so.
    await context.route(`${mock.url}/v1/feeds/${feedId}`, refuse)
    await sourceToggle(sheet).click()
    await expect(page.getByText("Failed to update source")).toBeVisible()
    await context.unroute(`${mock.url}/v1/feeds/${feedId}`, refuse)

    sheet = await openMore(page)
    await expect(sourceToggle(sheet)).toHaveAttribute("aria-checked", "false")

    // Turned on: only `crawler` is sent, the message names the source, and the state stays after
    // the sheet closes.
    const saved = page.waitForRequest(
      (request) =>
        request.method() === "PUT" && new URL(request.url()).pathname === `/v1/feeds/${feedId}`,
    )
    await sourceToggle(sheet).click()
    const request = await saved
    expect(request.postDataJSON()).toEqual({ crawler: true })
    await expect(
      page.getByText(`New stories from ${entry.feed.title} will come in full`),
    ).toBeVisible()
    await expect(page.getByRole("dialog", { name: "More", exact: true })).toBeHidden()

    sheet = await openMore(page)
    await expect(sourceToggle(sheet)).toHaveAttribute("aria-checked", "true")
    await expect(sourceToggle(sheet)).toContainText("On")
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    expect(await mock.json(`/v1/feeds/${feedId}`)).toMatchObject({ crawler: true })
  })
  expect(errors).toEqual([])
})

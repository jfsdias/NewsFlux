/**
 * Saved answers with the stories of All, as All sends them: the plain editorial list with the same
 * stories, and the same heights, for what All itself no longer shows as one
 * (docs/design/FEED_MAGAZINE.md).
 */
export const savedHoldsAll = (context) =>
  context.route(/\/v1\/entries\?.*\bstarred=true\b/, async (route) => {
    const url = new URL(route.request().url())
    url.searchParams.delete("starred")
    await route.fulfill({ response: await route.fetch({ url: url.href }) })
  })

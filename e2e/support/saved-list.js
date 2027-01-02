/**
 * Saved answers with the stories of All, as All asks for them: the plain editorial list with the same
 * stories, order and heights, for what All itself no longer shows as one
 * (docs/design/FEED_MAGAZINE.md).
 */
export const savedHoldsAll = (context) =>
  context.route(/\/v1\/entries\?.*\bstarred=true\b/, async (route) => {
    const url = new URL(route.request().url())
    url.searchParams.delete("starred")
    // Saved goes by last change, which the mock neither moves with the story nor filters by.
    const asked = url.search.replaceAll("changed_", "published_")
    await route.fulfill({
      response: await route.fetch({ url: `${url.origin}${url.pathname}${asked}` }),
    })
  })

// Node's direct tests require explicit sibling extensions.
import isArticleIntelligenceEnabled from "./article-intelligence-feature.js" // eslint-disable-line import/extensions
import { hasProvisionedApiKey } from "./auth.js" // eslint-disable-line import/extensions

// The single rule behind the AI & Summaries settings tab: the build enables Article Intelligence
// and the session holds a provisioned API key. Without it the tab (and its search entries) stays
// hidden instead of rendering an empty page.
export const isAiSummariesTabAvailable = (auth) =>
  isArticleIntelligenceEnabled() && hasProvisionedApiKey(auth)

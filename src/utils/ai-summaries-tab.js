// Node's direct tests require explicit sibling extensions.
import isArticleIntelligenceEnabled from "./article-intelligence-feature.js" // eslint-disable-line import/extensions
import { hasProvisionedApiKey } from "./auth.js" // eslint-disable-line import/extensions

import { isNative } from "@/platform/runtime"

/** Whether the NewsFlux server can write: the build has AI and the session a provisioned API key. */
export const isServerAiReady = (auth) =>
  isArticleIntelligenceEnabled() && hasProvisionedApiKey(auth)

// The single rule behind the AI & Summaries settings tab. On the web, without the server the tab (and
// its search entries) stays hidden instead of rendering an empty page. The phone app always has it:
// the phone can write by itself, and where it cannot yet the tab says what is missing.
export const isAiSummariesTabAvailable = (auth, native = isNative) =>
  native || isServerAiReady(auth)

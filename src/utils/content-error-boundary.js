// eslint-disable-next-line import/extensions -- Node ESM tests require the explicit extension.
import { getSafeExternalUrl } from "./url.js"

// A failed part recovers on its own when the content it shows is replaced (for example, the next article).
export const shouldResetContentBoundary = ({ hasError, previousResetKey, resetKey }) =>
  hasError && !Object.is(previousResetKey, resetKey)

// Retry is always offered; "Open original" only when the article has a web link.
export const getContentErrorActions = (originalUrl) => ({
  originalUrl: getSafeExternalUrl(originalUrl),
  canRetry: true,
})

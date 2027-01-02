/* eslint-disable import/extensions -- Node ESM needs explicit extensions. */
import { applyRuntimeProductIdentity } from "./product-identity.js"
/* eslint-enable import/extensions */

const FALLBACK_LANGUAGE = "en-US"

// Vite resolves the JSON locale modules; Node tests inject their own `loadPhrases` instead.
const importLocalePhrases = async (language) => {
  const phrasesModule = await import(`../locales/${language}.json`)
  return applyRuntimeProductIdentity(phrasesModule.default)
}

// Resolve an interface language to its phrases. A language whose file cannot be loaded falls
// back to en-US as a whole, so every consumer sees one consistent language.
export const resolveLanguage = async (language, loadPhrases = importLocalePhrases) => {
  try {
    return { language, phrases: await loadPhrases(language) }
  } catch (error) {
    console.error("Failed to load language:", error)
    return { language: FALLBACK_LANGUAGE, phrases: await loadPhrases(FALLBACK_LANGUAGE) }
  }
}

// Loads interface languages under a request token: when the language is switched while a load
// is still in flight, the stale load still resolves but never publishes (it returns null), so a
// slow earlier load cannot overwrite the language that was switched to later.
/**
 * @param {{ loadPhrases?: (language: string) => Promise<Object>, publish: (resolved: { language: string, phrases: Object }) => void }} options
 */
export const createLanguageLoader = ({ loadPhrases, publish }) => {
  let latestToken = 0

  return async (language) => {
    const token = ++latestToken
    const resolved = await resolveLanguage(language, loadPhrases)
    if (token !== latestToken) {
      return null
    }
    publish(resolved)
    return resolved
  }
}

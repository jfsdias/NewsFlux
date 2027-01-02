import { isNative } from "./runtime.js" // eslint-disable-line import/extensions

export class ReaderConnectionRequired extends Error {}

/**
 * Avoid a failed dynamic import while offline. Browsers can remember that failure for the life
 * of the page, which would keep the feature broken even after reconnecting.
 * @param {{ mustCheckCache: () => boolean, hasCachedFiles: (feature: string) => Promise<boolean> }} options
 */
export const createReaderModuleLoader = ({ mustCheckCache, hasCachedFiles }) => {
  const modules = new Map()
  /**
   * @template T
   * @param {string} feature
   * @param {() => Promise<T>} load
   * @returns {Promise<T>}
   */
  return (feature, load) => {
    if (modules.has(feature)) {
      return modules.get(feature)
    }
    const attempt = (async () => {
      if (mustCheckCache() && !(await hasCachedFiles(feature))) {
        throw new ReaderConnectionRequired()
      }
      return load()
    })()
    modules.set(feature, attempt)
    void attempt.catch(() => modules.delete(feature))
    return attempt
  }
}

let manifest = /** @type {Record<string, string[]> | null} */ (null)
const hasCachedFiles = async (feature) => {
  const base = import.meta.env.BASE_URL
  try {
    manifest ??= await globalThis
      .fetch(`${base}reader-assets.json`)
      .then((response) => response.json())
    const files = manifest?.[feature]
    if (!Array.isArray(files)) {
      return false
    }
    const hits = await Promise.all(files.map((file) => globalThis.caches.match(`${base}${file}`)))
    return hits.every(Boolean)
  } catch {
    return false
  }
}

export const loadOptionalReaderModule = createReaderModuleLoader({
  mustCheckCache: () => !isNative && import.meta.env.PROD && !navigator.onLine,
  hasCachedFiles,
})

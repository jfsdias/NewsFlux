import { isNative } from "./runtime.js" // eslint-disable-line import/extensions

export class ReaderConnectionRequired extends Error {}

/**
 * Avoid a failed dynamic import without a connection. Browsers can remember that failure for the
 * life of the page, which would keep the feature broken even after reconnecting.
 * @param {{ mustCheckFiles: () => boolean, hasFiles: (feature: string) => Promise<boolean> }} options
 */
export const createReaderModuleLoader = ({ mustCheckFiles, hasFiles }) => {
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
      if (mustCheckFiles() && !(await hasFiles(feature))) {
        throw new ReaderConnectionRequired()
      }
      return load()
    })()
    modules.set(feature, attempt)
    void attempt.catch(() => modules.delete(feature))
    return attempt
  }
}

/**
 * Whether the files of a feature are here: cached, or brought by the network now. The browser may
 * say it is online with no way to the server, so only the answer counts. Any answer will do: the
 * import then explains a file that the server no longer has.
 * @param {{ base: string, fetch: typeof globalThis.fetch, caches?: CacheStorage }} options
 */
export const createFileCheck = ({ base, fetch, caches }) => {
  let manifest = /** @type {Record<string, string[]> | null} */ (null)
  // An answer that is not the list says nothing of the files: the import does.
  const readManifest = async () => {
    const response = await fetch(`${base}reader-assets.json`)
    return response.json().catch(() => ({}))
  }
  /** @param {string} file */
  const bring = async (file) => {
    const url = `${base}${file}`
    if (!(await caches?.match(url))) {
      const response = await fetch(url)
      await response.blob()
    }
  }
  /** @param {string} feature */
  return async (feature) => {
    try {
      manifest ??= await readManifest()
      await Promise.all((manifest?.[feature] ?? []).map((file) => bring(file)))
      return true
    } catch {
      return false
    }
  }
}

let hasFiles = /** @type {((feature: string) => Promise<boolean>) | null} */ (null)
export const loadOptionalReaderModule = createReaderModuleLoader({
  mustCheckFiles: () => !isNative && import.meta.env.PROD,
  hasFiles: (feature) => {
    hasFiles ??= createFileCheck({
      base: import.meta.env.BASE_URL,
      fetch: (input, init) => globalThis.fetch(input, init),
      caches: globalThis.caches,
    })
    return hasFiles(feature)
  },
})
